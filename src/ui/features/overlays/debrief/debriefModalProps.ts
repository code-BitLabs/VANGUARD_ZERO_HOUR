import { Difficulty } from '@/src/schemas/common.schema';

export interface DebriefModalProps {
  onRestartCheckpoint?: () => void;
  onRetry: () => void;
  onChangeDifficulty?: (difficulty: Difficulty) => void;
  onNextMission: (nextId: number) => void;
  onReturnMenu: () => void;
  gpuRenderer?: string;
}
