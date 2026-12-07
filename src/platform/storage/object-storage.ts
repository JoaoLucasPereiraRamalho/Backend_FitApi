/** Metadados do objeto como o armazenamento os vê (o que o cliente realmente enviou). */
export interface StoredObject {
  sizeBytes: number;
  contentType: string | undefined;
}

/** Parte de um envio multipart que já chegou ao armazenamento. */
export interface UploadedPart {
  partNumber: number;
  etag: string;
  sizeBytes: number;
}

export interface UploadTarget {
  url: string;
  /** Cabeçalhos que o cliente precisa repetir no PUT, porque entram na assinatura. */
  headers: Record<string, string>;
}

/**
 * Porta do armazenamento S3-compatível. Os bytes nunca passam pela API: o cliente envia e baixa
 * por URL assinada; a API só confere o que chegou.
 */
export interface ObjectStorage {
  /** URL de PUT presa ao tipo e ao tamanho declarados (enviar outro tamanho invalida a assinatura). */
  presignUpload(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    expiresInSeconds: number;
  }): Promise<UploadTarget>;
  presignDownload(input: {
    key: string;
    expiresInSeconds: number;
    fileName?: string;
  }): Promise<string>;
  /** Grava um objeto gerado pela própria API (ex.: arquivo de exportação de dados). */
  putObject(input: { key: string; body: Uint8Array; contentType: string }): Promise<void>;
  /** `null` quando o objeto não existe. */
  head(key: string): Promise<StoredObject | null>;
  /** Primeiros bytes do objeto, para conferir o tipo real pelo conteúdo. */
  readStart(key: string, length: number): Promise<Uint8Array>;
  /** Apagar objeto que não existe não é erro. */
  delete(key: string): Promise<void>;

  // Envio em partes (vídeos): o cliente manda cada parte por URL assinada; a API abre, confere e
  // fecha o envio, sem tocar nos bytes.
  /** Abre o envio e devolve o id dele no armazenamento. */
  createMultipartUpload(input: { key: string; contentType: string }): Promise<string>;
  /** URL de PUT de uma parte (1 a 10000). */
  presignUploadPart(input: {
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<string>;
  /** Partes já recebidas, em ordem; `null` quando o envio não existe mais. */
  listParts(input: { key: string; uploadId: string }): Promise<UploadedPart[] | null>;
  /** Junta as partes num objeto só. */
  completeMultipartUpload(input: {
    key: string;
    uploadId: string;
    parts: UploadedPart[];
  }): Promise<void>;
  /** Descarta o envio e as partes; envio que não existe não é erro. */
  abortMultipartUpload(input: { key: string; uploadId: string }): Promise<void>;
}

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');
