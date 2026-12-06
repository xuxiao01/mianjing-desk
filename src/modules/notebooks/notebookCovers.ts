import saturn from './covers/saturn.jpg';
import mars from './covers/mars.jpg';
import neptune from './covers/neptune.jpg';
import nebula from './covers/nebula.jpg';

export const NOTEBOOK_COVERS = {
  saturn: { label: '土星光环', src: saturn },
  mars: { label: '火星晨光', src: mars },
  neptune: { label: '海王星蓝', src: neptune },
  nebula: { label: '紫雾行星', src: nebula },
} as const;

export type NotebookCover = keyof typeof NOTEBOOK_COVERS;

export const DEFAULT_NOTEBOOK_COVER: NotebookCover = 'saturn';

export function isNotebookCover(value: unknown): value is NotebookCover {
  return typeof value === 'string' && Object.hasOwn(NOTEBOOK_COVERS, value);
}
