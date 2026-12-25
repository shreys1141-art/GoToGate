import fs from 'node:fs';
import path from 'node:path';
import { BookingInputs, CredentialsStatus, TestReport, TestReportDTO } from './types.js';

export const REPORTS_ROOT = path.resolve(process.cwd(), 'reports');

const defaultBookingInputs: BookingInputs = {
  origin: 'Mumbai',
  destination: 'Bengaluru',
  departure_date: 'Sun Oct 08 2023',
  first_name: 'Aarav',
  last_name: 'Sharma',
  gender: 'male',
  phone_number: '9876543210',
  email: 'traveller@example.com',
  pincode: '400001',
  state: 'Maharashtra',
  appname: process.env.MAKEMYTRIP_APP_NAME || 'Python',
};

let currentInputs: BookingInputs = { ...defaultBookingInputs };
const reports: TestReport[] = [];
const reportsById = new Map<string, TestReport>();
let testCaseCount = 1;

export function ensureReportsDir(folderName: string): string {
  const dir = path.join(REPORTS_ROOT, folderName);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBookingInputs(): BookingInputs {
  return { ...currentInputs };
}

export function updateBookingInputs(partial: Partial<BookingInputs>): BookingInputs {
  const nextGender =
    partial.gender === 'female' || partial.gender === 'male'
      ? partial.gender
      : currentInputs.gender;

  currentInputs = {
    origin: (partial.origin ?? currentInputs.origin).trim(),
    destination: (partial.destination ?? currentInputs.destination).trim(),
    departure_date: (partial.departure_date ?? currentInputs.departure_date).trim(),
    first_name: (partial.first_name ?? currentInputs.first_name).trim(),
    last_name: (partial.last_name ?? currentInputs.last_name).trim(),
    gender: nextGender,
    phone_number: (partial.phone_number ?? currentInputs.phone_number).trim(),
    email: (partial.email ?? currentInputs.email).trim(),
    pincode: (partial.pincode ?? currentInputs.pincode).trim(),
    state: (partial.state ?? currentInputs.state).trim(),
    appname: (partial.appname ?? currentInputs.appname).trim() || 'Python',
  };
  return getBookingInputs();
}

export function getCredentialsStatus(): CredentialsStatus {
  return {
    hasUsername: Boolean(process.env.MAKEMYTRIP_USERNAME?.trim()),
    hasPassword: Boolean(process.env.MAKEMYTRIP_PASSWORD?.trim()),
    hasAppPassword: Boolean(process.env.MAKEMYTRIP_APP_PASSWORD?.trim()),
    appname: currentInputs.appname,
  };
}

export function nextFolderName(): string {
  const folder = `test${String(testCaseCount).padStart(2, '0')}_screenshots`;
  testCaseCount += 1;
  return folder;
}

export function saveReport(report: TestReport): TestReport {
  reports.unshift(report);
  reportsById.set(report.id, report);
  if (reports.length > 30) {
    const removed = reports.pop();
    if (removed) {
      reportsById.delete(removed.id);
    }
  }
  return report;
}

export function getReportById(id: string): TestReport | undefined {
  return reportsById.get(id);
}

export function listReportsDTO(): TestReportDTO[] {
  return reports.map(toReportDTO);
}

export function toReportDTO(report: TestReport): TestReportDTO {
  return {
    id: report.id,
    suite: report.suite,
    mode: report.mode,
    targetUrl: report.targetUrl,
    testClass: report.testClass,
    folderName: report.folderName,
    status: report.status,
    summary: report.summary,
    startedAt: report.startedAt,
    finishedAt: report.finishedAt,
    durationMs: report.durationMs,
    steps: report.steps,
    screenshots: report.screenshots.map((shot) => ({
      name: shot.name,
      fileName: shot.fileName,
      mimeType: shot.mimeType,
      caption: shot.caption,
      capturedAt: shot.capturedAt,
      url: `/api/reports/${encodeURIComponent(report.id)}/screenshots/${encodeURIComponent(shot.name)}`,
    })),
  };
}
