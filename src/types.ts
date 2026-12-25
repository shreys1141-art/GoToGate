export interface BookingInputs {
  origin: string;
  destination: string;
  departure_date: string;
  first_name: string;
  last_name: string;
  gender: 'male' | 'female';
  phone_number: string;
  email: string;
  pincode: string;
  state: string;
  appname: string;
}

export interface CredentialsStatus {
  hasUsername: boolean;
  hasPassword: boolean;
  hasAppPassword: boolean;
  appname: string;
}

export type SuiteName = 'booking' | 'login' | 'all';
export type RunMode = 'live' | 'sandbox';

export interface TestStepLog {
  index: number;
  action: string;
  target?: string;
  detail: string;
  status: 'passed' | 'failed' | 'skipped';
  timestamp: string;
}

export interface ScreenshotArtifact {
  name: string;
  fileName: string;
  filePath: string;
  mimeType: 'image/png';
  caption: string;
  capturedAt: string;
}

export interface ScreenshotSummary {
  name: string;
  fileName: string;
  mimeType: 'image/png';
  caption: string;
  capturedAt: string;
  url: string;
}

export interface TestReport {
  id: string;
  suite: 'booking' | 'login';
  mode: RunMode;
  targetUrl: string;
  testClass: string;
  folderName: string;
  status: 'passed' | 'failed';
  summary: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  steps: TestStepLog[];
  screenshots: ScreenshotArtifact[];
}

export interface TestReportDTO extends Omit<TestReport, 'screenshots'> {
  screenshots: ScreenshotSummary[];
}

export interface SuiteRunResponse {
  overallPassed: boolean;
  message: string;
  reports: TestReportDTO[];
}
