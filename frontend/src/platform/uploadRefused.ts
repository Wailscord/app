export class UploadRefused extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`Upload refused (${code})`);
    this.name = "UploadRefused";
    this.code = code;
  }
}
