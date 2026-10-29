import * as pdfjsLib from '../vendor/pdfjs-4.10.38.min.js';

export const PDFJS_WORKER_URL = new URL('../vendor/pdfjs-worker-4.10.38.min.js', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
globalThis.pdfjsLib = pdfjsLib;
