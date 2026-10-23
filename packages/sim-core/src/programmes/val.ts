// Val builders for the library data files (spec §11.5 "Value and provenance"). Pure.
import type { Val } from './types';

type V = Val['v'];
type Extra = Pick<Val, 'read' | 'note'>;

/** sourced: `ref` names a brief id with page / table (S20 Table 9.5 p. 122, T9) or an RM-n id read on the page. */
export const src = (v: V, unit: string, ref: string, extra: Extra = {}): Val => ({ v, unit, prov: 'sourced', ref, ...extra });
/** derived: `ref` states the derivation and its inputs. */
export const der = (v: V, unit: string, ref: string, extra: Extra = {}): Val => ({ v, unit, prov: 'derived', ref, ...extra });
/** assumption (the A of the spec); `ref` optional (an RM id read only in a search summary stays here, read "s"). */
export const asm = (v: V, unit: string, ref?: string, extra: Extra = {}): Val => ({ v, unit, prov: 'assumption', ...(ref !== undefined ? { ref } : {}), ...extra });
