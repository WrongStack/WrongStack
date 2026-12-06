/**
 * Browser-safe editing helpers for Loom items (`@wrongstack/loom/edit`).
 * Nothing here touches the file system or Node built-ins.
 */

export {
  type InputDef,
  type InputType,
  isTerminal,
  type LoopDef,
  NODE_TYPES,
  type NodeType,
  TERMINAL_FAILURE,
  TERMINAL_SUCCESS,
} from '../types.js';
export { ItemEditDoc } from './item-edit.js';
export {
  type EditEdge,
  type EditModel,
  freshNodeId,
  LoomEditError,
  type MetaKey,
  PipelineEditDoc,
} from './pipeline-edit.js';
export {
  type FieldKind,
  type FieldSpec,
  INPUT_TYPES,
  NODE_FIELDS,
  nodeDefaults,
  nodeFields,
  PROFILE_FIELDS,
} from './specs.js';
