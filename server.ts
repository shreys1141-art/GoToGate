import express, { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findChromiumExecutable,
  getCdpEndpoint,
  runPlaywrightBookingTest,
  runPlaywrightLoginTest,
  validateCdpEndpoint,
} from './src/browserRunner.js';
import {
  getBookingInputs,
  getCredentialsStatus,
  getReportById,
  listReportsDTO,
  toReportDTO,
  updateBookingInputs,
} from './src/store.js';
import { BookingInputs, RunMode, SuiteName, SuiteRunResponse } from './src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const publicDir = fs.existsSync(path.join(__dirname, 'public'))
  ? path.join(__dirname, 'public')
  : path.resolve(__dirname, '..', 'public');

const port = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '100kb' }));

let isTestRunning = false;

function readStringField(value: unknown, maxLen = 120): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return undefined;
  return trimmed;
}

function readParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

app.get('/api/health', (_req: Request, res: Response) => {
  const chromiumPath = findChromiumExecutable();
  res.json({
    status: 'ok',
    engine: 'playwright-chromium',
    chromiumAvailable: Boolean(chromiumPath),
    cdpConfigured: Boolean(getCdpEndpoint()),
    running: isTestRunning,
  });
});

app.get('/api/config', (_req: Request, res: Response) => {
  const chromiumPath = findChromiumExecutable();
  res.json({
    inputs: getBookingInputs(),
    credentials: getCredentialsStatus(),
    baseUrl: process.env.MAKEMYTRIP_BASE_URL || 'https://www.makemytrip.com/',
    chromiumAvailable: Boolean(chromiumPath),
    cdpConfigured: Boolean(getCdpEndpoint()),
    running: isTestRunning,
  });
});

app.put('/api/config', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Request body must be a JSON object.' });
    return;
  }

  const update: Partial<BookingInputs> = {};
  const stringFields: Array<Exclude<keyof BookingInputs, 'gender'>> = [
    'origin',
    'destination',
    'departure_date',
    'first_name',
    'last_name',
    'phone_number',
    'email',
    'pincode',
    'state',
    'appname',
  ];

  for (const field of stringFields) {
    if (body[field] !== undefined) {
      const value = readStringField(body[field]);
      if (!value) {
        res.status(400).json({ error: `Field "${field}" must be a non-empty string.` });
        return;
      }
      update[field] = value;
    }
  }

  if (body.gender !== undefined) {
    if (body.gender !== 'male' && body.gender !== 'female') {
      res.status(400).json({ error: 'Field "gender" must be "male" or "female".' });
      return;
    }
    update.gender = body.gender;
  }

  const inputs = updateBookingInputs(update);
  res.json({
    inputs,
    credentials: getCredentialsStatus(),
  });
});

app.get('/api/reports', (_req: Request, res: Response) => {
  res.json({ reports: listReportsDTO() });
});

app.get('/api/reports/:id', (req: Request, res: Response) => {
  const report = getReportById(readParam(req.params.id));
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json({ report: toReportDTO(report) });
});

app.get('/api/reports/:id/screenshots/:name', (req: Request, res: Response) => {
  const report = getReportById(readParam(req.params.id));
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }

  const shotName = readParam(req.params.name);
  const shot = report.screenshots.find((item) => item.name === shotName);
  if (!shot || !fs.existsSync(shot.filePath)) {
    res.status(404).json({ error: 'Screenshot not found.' });
    return;
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${shot.fileName}"`);
  }
  res.sendFile(shot.filePath);
});

app.post('/api/tests/run', async (req: Request, res: Response) => {
  if (isTestRunning) {
    res.status(409).json({ error: 'A browser test run is already in progress. Please wait for it to finish.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawSuite = body.suite === undefined ? 'booking' : body.suite;
  const rawMode = body.mode === undefined ? 'sandbox' : body.mode;

  if (rawSuite !== 'booking' && rawSuite !== 'login' && rawSuite !== 'all') {
    res.status(400).json({ error: 'suite must be one of "booking", "login", or "all".' });
    return;
  }
  if (rawMode !== 'live' && rawMode !== 'sandbox') {
    res.status(400).json({ error: 'mode must be "live" or "sandbox".' });
    return;
  }

  const suite: SuiteName = rawSuite;
  const mode: RunMode = rawMode;
  let cdpEndpoint: string | undefined;
  if (body.cdpEndpoint !== undefined && body.cdpEndpoint !== '') {
    if (typeof body.cdpEndpoint !== 'string') {
      res.status(400).json({ error: 'cdpEndpoint must be a string URL.' });
      return;
    }
    const validated = validateCdpEndpoint(body.cdpEndpoint, false);
    if (!validated) {
      res.status(400).json({
        error: 'cdpEndpoint must be a localhost HTTP/WS URL (for example, http://127.0.0.1:19988/).',
      });
      return;
    }
    cdpEndpoint = validated;
  }

  const targetUrl =
    mode === 'live'
      ? process.env.MAKEMYTRIP_BASE_URL || 'https://www.makemytrip.com/'
      : `http://127.0.0.1:${port}/sandbox/makemytrip.html`;

  const inputs = getBookingInputs();
  const executed = [];

  isTestRunning = true;
  try {
    if (suite === 'booking' || suite === 'all') {
      executed.push(await runPlaywrightBookingTest(inputs, mode, targetUrl, cdpEndpoint));
    }
    if (suite === 'login' || suite === 'all') {
      executed.push(await runPlaywrightLoginTest(mode, targetUrl, cdpEndpoint));
    }

    const overallPassed = executed.every((report) => report.status === 'passed');
    const response: SuiteRunResponse = {
      overallPassed,
      message: overallPassed ? 'All tests passed!' : 'Some tests failed. Review screenshots and steps below.',
      reports: executed.map(toReportDTO),
    };
    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected browser runner error.';
    res.status(500).json({ error: message });
  } finally {
    isTestRunning = false;
  }
});

app.use(express.static(publicDir));

app.get('*', (req: Request, res: Response) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'API route not found.' });
    return;
  }
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(port, '0.0.0.0', () => {
  console.log(`MakeMyTripBot server listening on http://0.0.0.0:${port}`);
});
