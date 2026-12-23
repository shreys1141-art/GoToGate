import express, { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getBookingInputs,
  getCredentialsStatus,
  getReportById,
  listReportsDTO,
  toReportDTO,
  updateBookingInputs,
} from './src/store.js';
import { runFlightBookingTest, runGoogleLoginTest } from './src/testSuites.js';
import { BookingInputs, SuiteName, SuiteRunResponse } from './src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const publicDir = fs.existsSync(path.join(__dirname, 'public'))
  ? path.join(__dirname, 'public')
  : path.resolve(__dirname, '..', 'public');

const app = express();
app.use(express.json({ limit: '100kb' }));

function readStringField(value: unknown, maxLen = 120): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return undefined;
  return trimmed;
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', mode: 'simulated-webdriver' });
});

app.get('/api/config', (_req: Request, res: Response) => {
  res.json({
    inputs: getBookingInputs(),
    credentials: getCredentialsStatus(),
    baseUrl: process.env.MAKEMYTRIP_BASE_URL || 'https://www.makemytrip.com/',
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

function readParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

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
  if (!shot) {
    res.status(404).json({ error: 'Screenshot not found.' });
    return;
  }

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(shot.svgContent);
});

app.post('/api/tests/run', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawSuite = body.suite === undefined ? 'booking' : body.suite;

  if (rawSuite !== 'booking' && rawSuite !== 'login' && rawSuite !== 'all') {
    res.status(400).json({ error: 'suite must be one of "booking", "login", or "all".' });
    return;
  }

  const suite: SuiteName = rawSuite;
  const inputs = getBookingInputs();
  const executed = [];

  if (suite === 'booking' || suite === 'all') {
    executed.push(runFlightBookingTest(inputs));
  }
  if (suite === 'login' || suite === 'all') {
    executed.push(runGoogleLoginTest());
  }

  const overallPassed = executed.every((report) => report.status === 'passed');
  const response: SuiteRunResponse = {
    overallPassed,
    message: overallPassed ? 'All tests passed!' : 'Some tests failed.',
    reports: executed.map(toReportDTO),
  };

  res.json(response);
});

app.use(express.static(publicDir));

app.get('*', (req: Request, res: Response) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'API route not found.' });
    return;
  }
  res.sendFile(path.join(publicDir, 'index.html'));
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`MakeMyTripBot server listening on http://0.0.0.0:${port}`);
});
