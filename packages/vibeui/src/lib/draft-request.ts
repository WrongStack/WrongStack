/** An image in the input. */
export interface Attachment {
  id: string;
  data: string;
  mediaType: string;
  name: string;
}

/** Something to put into the input of a conversation. */
export interface DraftRequest {
  id: string;
  sessionId: string;
  text?: string;
  reference?: string;
  images?: Attachment[];
}
