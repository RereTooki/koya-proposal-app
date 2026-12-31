// The writer the PDF library is built on, used by the tests to make sample files.
declare module "pdfkit" {
  export default class PDFDocument {
    constructor(options?: Record<string, unknown>);
    on(event: "data", listener: (chunk: Uint8Array) => void): this;
    on(event: "end", listener: () => void): this;
    text(value: string, x?: number, y?: number): this;
    rect(x: number, y: number, width: number, height: number): this;
    fill(colour: string): this;
    end(): void;
  }
}
