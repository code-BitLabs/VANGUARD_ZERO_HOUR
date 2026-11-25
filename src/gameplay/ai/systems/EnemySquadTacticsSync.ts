import { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import { SquadTacticsCoordinator, SquadTacticalUnitInput } from '@/src/gameplay/ai/SquadTacticsCoordinator';
import { WorkerBridge, PathQuery3D, PathWaypoint3D } from '@/src/workers/WorkerBridge';
import { PlayerController } from '@/src/gameplay/player/PlayerController';

export interface NavPathInboxItem {
  unitId: string;
  wp: PathWaypoint3D;
}

export class EnemySquadTacticsSync {
  private squadEvalAccum = 0;
  private pathSyncAccum = 0;
  private readonly _squadEvalInputsScratch: SquadTacticalUnitInput[] = [];
  private readonly _pathQueriesScratch: PathQuery3D[] = [];
  private readonly _pathActiveUnitsScratch: EnemyUnit[] = [];
  public readonly navPathInbox: NavPathInboxItem[] = [];

  constructor(private readonly squadTactics: SquadTacticsCoordinator) {}

  public flushNavPathInbox(enemyById: Map<string, EnemyUnit>): void {
    if (this.navPathInbox.length === 0) return;
    for (let i = 0; i < this.navPathInbox.length; i++) {
      const item = this.navPathInbox[i];
      const u = enemyById.get(item.unitId);
      if (u && u.alive && !u.isRidingLift) {
        u.waypoint.set(item.wp.wx, item.wp.wy, item.wp.wz);
        u.hasValidWaypoint = true;
        u.activePortalId = item.wp.portalId;
        u.activePortalKind = item.wp.portalKind;
        u.targetLiftId = item.wp.liftId;
        u.targetFloorIndex = item.wp.targetFloorIndex;
      }
    }
    this.navPathInbox.length = 0;
  }

  public updateSquadTactics(
    dt: number,
    enemies: EnemyUnit[],
    player: PlayerController
  ): void {
    this.squadEvalAccum += dt;
    if (this.squadEvalAccum < 0.35) return;
    this.squadEvalAccum = 0;

    let anyLos = false;
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;

    this._squadEvalInputsScratch.length = enemies.length;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.alive && e.hasLos) anyLos = true;
      let slot = this._squadEvalInputsScratch[i];
      const hpRatio = e.maxHealth > 0 ? e.health / e.maxHealth : 0;
      const distP = Math.hypot(e.position.x - px, e.position.z - pz);
      const elevDelta = e.position.y - py;
      const suppressedOrHit = e.state === 'RETREATING' || e.isReloading;
      if (!slot) {
        slot = {
          id: e.id,
          squadId: e.squadId,
          archetype: e.archetype,
          role: e.role,
          alive: e.alive,
          healthRatio: hpRatio,
          hasLos: e.hasLos,
          isSuppressedOrHit: suppressedOrHit,
          distanceToPlayer: distP,
          elevationDelta: elevDelta,
          shotsFiredSinceRelocate: e.shotsFiredSinceRelocate,
        };
        this._squadEvalInputsScratch[i] = slot;
      } else {
        slot.id = e.id;
        slot.squadId = e.squadId;
        slot.archetype = e.archetype;
        slot.role = e.role;
        slot.alive = e.alive;
        slot.healthRatio = hpRatio;
        slot.hasLos = e.hasLos;
        slot.isSuppressedOrHit = suppressedOrHit;
        slot.distanceToPlayer = distP;
        slot.elevationDelta = elevDelta;
        slot.shotsFiredSinceRelocate = e.shotsFiredSinceRelocate;
      }
    }

    const orders = this.squadTactics.evaluateSquads(
      this._squadEvalInputsScratch,
      player.isOccupyingVehicle(),
      !anyLos
    );
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      e.squadOrder = e.alive ? (orders.get(e.id) ?? null) : null;
    }
  }

  public updateOffThreadPaths(
    dt: number,
    enemies: EnemyUnit[],
    workerBridge: WorkerBridge,
    playerPy: number,
    navEpoch: number
  ): void {
    this.pathSyncAccum += dt;
    if (this.pathSyncAccum < 0.45) return;
    this.pathSyncAccum = 0;

    this._pathActiveUnitsScratch.length = 0;
    this._pathQueriesScratch.length = 0;
    for (let i = 0; i < enemies.length && this._pathActiveUnitsScratch.length < 8; i++) {
      const e = enemies[i];
      if (
        e.alive &&
        !e.isRidingLift &&
        e.state !== 'DEAD' &&
        e.state !== 'UNAWARE' &&
        e.state !== 'SUSPICIOUS' &&
        (e.coverTarget !== null || e.lastKnownPosition !== null)
      ) {
        this._pathActiveUnitsScratch.push(e);
        const target =
          e.coverTarget && (e.state === 'REPOSITIONING' || e.state === 'RETREATING')
            ? e.coverTarget
            : (e.lastKnownPosition ?? e.patrolOrigin);
        const targetY =
          e.coverTarget && (e.state === 'REPOSITIONING' || e.state === 'RETREATING')
            ? e.coverTarget.y
            : e.lastKnownPosition
              ? Math.max(0, e.lastKnownPosition.y - 1.0)
              : e.patrolOrigin.y;
        this._pathQueriesScratch.push({
          sx: e.position.x,
          sy: e.position.y,
          sz: e.position.z,
          tx: target.x,
          ty: Number.isFinite(targetY) ? targetY : playerPy,
          tz: target.z,
          profileId: e.agentProfile,
        });
      }
    }

    if (this._pathActiveUnitsScratch.length > 0 && workerBridge.isHealthy()) {
      const dispatchedIds = this._pathActiveUnitsScratch.map((u) => u.id);
      const requestEpoch = navEpoch;
      void workerBridge.requestPaths3D(this._pathQueriesScratch).then((waypoints) => {
        if (requestEpoch !== navEpoch) return;
        if (!waypoints || enemies.length === 0) return;
        for (let i = 0; i < Math.min(waypoints.length, dispatchedIds.length); i++) {
          const wp = waypoints[i];
          if (wp) {
            this.navPathInbox.push({ unitId: dispatchedIds[i], wp });
          }
        }
      });
    }
  }

  public reset(): void {
    this.squadEvalAccum = 0;
    this.pathSyncAccum = 0;
    this.navPathInbox.length = 0;
    this._squadEvalInputsScratch.length = 0;
    this._pathQueriesScratch.length = 0;
    this._pathActiveUnitsScratch.length = 0;
  }
}
