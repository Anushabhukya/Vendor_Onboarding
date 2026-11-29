// Bundled into vendor/pdf.bundle.js so PDF reading works offline, even when index.html is opened from disk.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
globalThis.pdfjsWorker = worker;
globalThis.pdfjsLib = pdfjs;
