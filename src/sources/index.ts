import { policeAdapter } from './police';
import { traAdapter } from './tra';
import type { SourceAdapter } from './types';
import { youbikeAdapter } from './youbike';

export const ADAPTERS: SourceAdapter[] = [policeAdapter, traAdapter, youbikeAdapter];

export * from './types';
