import { policeAdapter } from './police';
import { traAdapter } from './tra';
import type { SourceAdapter, SourceId } from './types';
import { youbikeAdapter } from './youbike';

export const ADAPTERS: SourceAdapter[] = [policeAdapter, traAdapter, youbikeAdapter];

export const SOURCE_IDS: SourceId[] = ADAPTERS.map((a) => a.id);

export * from './types';
