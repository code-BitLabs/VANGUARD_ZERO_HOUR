import { ProceduralPattern, synthesizePbrPixels } from '@/src/core/pbrSynthesisCore';

interface PbrSynthRequest {
  requestId: number;
  pattern: ProceduralPattern;
  size: number;
}

interface PbrSynthResponse {
  requestId: number;
  pattern: ProceduralPattern;
  size: number;
  albedoData: Uint8Array;
  normalData: Uint8Array;
  rmData: Uint8Array;
  estimatedBytes: number;
}

interface PbrSynthErrorResponse {
  requestId: number;
  error: string;
}

export type PbrSynthWorkerResponse = PbrSynthResponse | PbrSynthErrorResponse;

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PbrSynthRequest>) => void) | null;
  postMessage: (msg: PbrSynthWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (ev: MessageEvent<PbrSynthRequest>) => {
  const { requestId, pattern, size } = ev.data;
  try {
    const result = synthesizePbrPixels(pattern, size);
    const response: PbrSynthResponse = {
      requestId,
      pattern,
      size,
      albedoData: result.albedoData,
      normalData: result.normalData,
      rmData: result.rmData,
      estimatedBytes: result.estimatedBytes,
    };
    workerScope.postMessage(response, [
      result.albedoData.buffer,
      result.normalData.buffer,
      result.rmData.buffer,
    ]);
  } catch (err) {
    workerScope.postMessage({
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
