import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { DefeatModal } from './debrief/DefeatModal';
import { DebriefModalProps } from './debrief/debriefModalProps';
import { VictoryModal } from './debrief/VictoryModal';

export type DebriefScreenProps = DebriefModalProps;

export function DebriefScreen(props: DebriefScreenProps) {
  const debrief = useGameSessionStore((s) => s.debrief);
  if (!debrief) return null;

  return debrief.victory ? (
    <VictoryModal debrief={debrief} {...props} />
  ) : (
    <DefeatModal debrief={debrief} {...props} />
  );
}
