import { type Document, isMap, parseDocument, YAMLMap } from 'yaml';
import { LoomEditError } from './pipeline-edit.js';
import { printEdited } from './print.js';

/**
 * Field edits to a flat YAML item such as a profile. Like the pipeline
 * editor, an unedited document prints back as the text it was read from.
 */
export class ItemEditDoc {
  private dirty = false;

  private constructor(
    private readonly original: string,
    private readonly doc: Document,
  ) {}

  static parse(text: string): ItemEditDoc {
    const doc = parseDocument(text) as unknown as Document;
    if (doc.errors.length) throw new LoomEditError(doc.errors.map((e) => e.message).join('\n'));
    if (doc.contents !== null && !isMap(doc.contents)) {
      throw new LoomEditError('This item is a YAML map');
    }
    if (doc.contents === null) doc.contents = new YAMLMap();
    return new ItemEditDoc(text, doc);
  }

  /** A new profile with only its id. */
  static createProfile(id: string): ItemEditDoc {
    return ItemEditDoc.parse(`id: ${id}\n`);
  }

  get changed(): boolean {
    return this.dirty;
  }

  toString(): string {
    return this.dirty ? printEdited(this.original, this.doc) : this.original;
  }

  values(): Record<string, unknown> {
    return (this.doc.toJS({ maxAliasCount: 50 }) ?? {}) as Record<string, unknown>;
  }

  /** Set (or with `undefined`, remove) a dotted field. */
  set(path: string, value: unknown): void {
    const keys = path.split('.');
    if (value === undefined || (Array.isArray(value) && value.length === 0)) {
      this.doc.deleteIn(keys);
      for (let n = keys.length - 1; n > 0; n -= 1) {
        const parent = this.doc.getIn(keys.slice(0, n), true);
        if (isMap(parent) && parent.items.length === 0) this.doc.deleteIn(keys.slice(0, n));
        else break;
      }
    } else {
      this.doc.setIn(keys, this.doc.createNode(value, { flow: Array.isArray(value) }));
    }
    this.dirty = true;
  }
}
