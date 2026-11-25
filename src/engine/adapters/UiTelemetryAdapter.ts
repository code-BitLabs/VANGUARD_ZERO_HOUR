import { PresentationCueBuffer, UiFeedCue } from '@/src/gameplay/simulation/PresentationCueBuffer';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { uiStore } from '@/src/stores/uiStore';

export class UiTelemetryAdapter {
  private lastHudPublishSec = 0;
  private readonly hudPublishIntervalSec = 1 / 18; // 18 Hz cadence

  public drainPresentationUi(cueBuffer: PresentationCueBuffer): void {
    cueBuffer.drainUi((cue: UiFeedCue) => {
      switch (cue.kind) {
        case 'hit_feedback': {
          if (cue.hitKind && cue.damage !== undefined) {
            gameSessionStore
              .getState()
              .triggerHit(
                Boolean(cue.isHeadshot),
                Boolean(cue.isKill),
                cue.damage,
                cue.hitKind
              );
          }
          break;
        }
        case 'kill_feed': {
          if (cue.killFeedItem) {
            gameSessionStore.getState().pushKillFeed(cue.killFeedItem);
          }
          break;
        }
        case 'alert': {
          if (cue.text) {
            uiStore.getState().showToast(cue.text, undefined, 'info');
          }
          break;
        }
        case 'subtitle': {
          if (cue.text) {
            uiStore.getState().showToast(cue.text, undefined, 'info');
          }
          break;
        }
      }
    });
  }

  public shouldPublishHud(nowSec: number): boolean {
    if (nowSec - this.lastHudPublishSec >= this.hudPublishIntervalSec) {
      this.lastHudPublishSec = nowSec;
      return true;
    }
    return false;
  }
}
