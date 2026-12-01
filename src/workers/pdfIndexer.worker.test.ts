import { describe, expect, it, vi } from 'vitest';
import {
  createOcrMessageController,
  type OcrWorkerLike,
  type PdfIndexWorkerResponse,
} from './pdfIndexer.worker';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeMockPdfLoader() {
  return () => ({
    promise: Promise.resolve({
      numPages: 1,
      async getPage(pageNumber: number) {
        return { pageNumber, cleanup() {} };
      },
      async cleanup() {},
    } as unknown as never),
    destroy: async () => {},
  });
}

const basePayload = {
  buffer: new ArrayBuffer(8),
  bookTitle: 'Rulebook',
  systemId: 'wod',
  lang: 'eng' as const,
};

describe('createOcrMessageController concurrent job & worker guard', () => {
  it('aborts superseded job 1, preserves job 2 worker handle across job 1 finally, and lets ABORT_INDEXING terminate job 2', async () => {
    const emitted: PdfIndexWorkerResponse[] = [];
    const rec1Gate = deferred<void>();
    const rec1Done = deferred<{ data: { text: string } }>();
    const rec2Gate = deferred<void>();
    const rec2Done = deferred<{ data: { text: string } }>();

    const worker1: OcrWorkerLike = {
      recognize: vi.fn(async () => {
        rec1Gate.resolve();
        return rec1Done.promise;
      }),
      terminate: vi.fn(async () => {}),
    };
    const worker2: OcrWorkerLike = {
      recognize: vi.fn(async () => {
        rec2Gate.resolve();
        return rec2Done.promise;
      }),
      terminate: vi.fn(async () => {}),
    };

    let workerIdx = 0;
    const controller = createOcrMessageController({
      createOcrWorker: async () => {
        workerIdx += 1;
        return workerIdx === 1 ? worker1 : worker2;
      },
      postMessage: (msg) => emitted.push(msg),
      renderPageToImage: async () => new Uint8Array([1]) as unknown as Blob,
      loadPdfDocument: makeMockPdfLoader(),
    });

    const job1Promise = controller.handleMessage({
      type: 'START_OCR_INDEXING',
      payload: { ...basePayload, jobId: 'job-1', bookId: 'book-1' },
    });
    await rec1Gate.promise;

    const job2Promise = controller.handleMessage({
      type: 'START_OCR_INDEXING',
      payload: { ...basePayload, jobId: 'job-2', bookId: 'book-2' },
    });
    expect(worker1.terminate).toHaveBeenCalledTimes(1);
    await rec2Gate.promise;
    expect(worker2.terminate).not.toHaveBeenCalled();

    rec1Done.resolve({ data: { text: 'stale page' } });
    await job1Promise;

    expect(emitted).toContainEqual({ type: 'aborted', jobId: 'job-1', bookId: 'book-1' });
    expect(emitted.some((m) => m.type === 'complete' && m.jobId === 'job-1')).toBe(false);
    expect(worker2.terminate).not.toHaveBeenCalled();

    await controller.handleMessage({ type: 'ABORT_INDEXING' });
    expect(worker2.terminate).toHaveBeenCalledTimes(1);

    rec2Done.resolve({ data: { text: 'aborted page' } });
    await job2Promise;
    expect(emitted).toContainEqual({ type: 'aborted', jobId: 'job-2', bookId: 'book-2' });
    expect(emitted.some((m) => m.type === 'complete' && m.jobId === 'job-2')).toBe(false);
  });

  it('immediately terminates a superseded worker that finishes spinning up after job 2 started', async () => {
    const emitted: PdfIndexWorkerResponse[] = [];
    const worker1InitEntered = deferred<void>();
    const worker1Init = deferred<OcrWorkerLike>();
    const rec2Gate = deferred<void>();
    const rec2Done = deferred<{ data: { text: string } }>();

    const staleWorker1: OcrWorkerLike = {
      recognize: vi.fn(async () => ({ data: { text: 'unused' } })),
      terminate: vi.fn(async () => {}),
    };
    const worker2: OcrWorkerLike = {
      recognize: vi.fn(async () => {
        rec2Gate.resolve();
        return rec2Done.promise;
      }),
      terminate: vi.fn(async () => {}),
    };

    let workerIdx = 0;
    const controller = createOcrMessageController({
      createOcrWorker: async () => {
        workerIdx += 1;
        if (workerIdx === 1) {
          worker1InitEntered.resolve();
          return worker1Init.promise;
        }
        return worker2;
      },
      postMessage: (msg) => emitted.push(msg),
      renderPageToImage: async () => new Uint8Array([1]) as unknown as Blob,
      loadPdfDocument: makeMockPdfLoader(),
    });

    const job1Promise = controller.handleMessage({
      type: 'START_OCR_INDEXING',
      payload: { ...basePayload, jobId: 'job-1', bookId: 'book-1' },
    });
    await worker1InitEntered.promise;

    const job2Promise = controller.handleMessage({
      type: 'START_OCR_INDEXING',
      payload: { ...basePayload, jobId: 'job-2', bookId: 'book-2' },
    });
    await rec2Gate.promise;

    worker1Init.resolve(staleWorker1);
    await job1Promise;

    expect(staleWorker1.terminate).toHaveBeenCalled();
    expect(emitted).toContainEqual({ type: 'aborted', jobId: 'job-1', bookId: 'book-1' });
    expect(worker2.terminate).not.toHaveBeenCalled();

    await controller.handleMessage({ type: 'ABORT_INDEXING' });
    expect(worker2.terminate).toHaveBeenCalledTimes(1);

    rec2Done.resolve({ data: { text: 'done' } });
    await job2Promise;
    expect(emitted).toContainEqual({ type: 'aborted', jobId: 'job-2', bookId: 'book-2' });
  });
});
