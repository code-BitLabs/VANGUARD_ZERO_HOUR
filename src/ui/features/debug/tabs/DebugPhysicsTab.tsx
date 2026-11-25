import React from 'react';
import type { PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import type { CombatDebugSnapshot } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import { MetricTile } from '../MetricTile';

export const PhysicsDebugTab = React.memo(function PhysicsDebugTab({
  physics,
  physicsBodyFilter,
  deferredPhysicsBodyFilter,
  selectedPhysicsBodyId,
  onChangeFilter,
  onSelectBody,
}: {
  physics: NonNullable<CombatDebugSnapshot['physics']>;
  physicsBodyFilter: string;
  deferredPhysicsBodyFilter: string;
  selectedPhysicsBodyId: string | null;
  onChangeFilter: (next: string) => void;
  onSelectBody: (id: string | null) => void;
}) {
  const selectedPhysicsBody: PhysicsBodyInspectorRow | null =
    physics.bodies.find((b) => b.id === selectedPhysicsBodyId) ?? null;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="Physics Solver"
          value="PhysicsWorld + BVH"
          sub={`Fixed Step: ${Math.round(1 / physics.fixedTimestepSec)}Hz (${(physics.fixedTimestepSec * 1000).toFixed(1)}ms)`}
        />
        <MetricTile
          label="Bodies (Tot / Stat / Dyn)"
          value={`${physics.totalBodies} (${physics.staticBodiesCount}S / ${physics.dynamicBodiesCount + physics.kinematicBodiesCount + physics.characterBodiesCount}D)`}
          sub={`Slopes: ${physics.slopeWireframes?.length ?? 0} · Ladders: ${physics.ladderWireframes?.length ?? 0} · Flags: ${physics.traversalIntegrityFlags?.length ?? 0}`}
        />
        <MetricTile
          label="Per-Frame Queries"
          value={`Col:${physics.collisionChecksPerFrame} Ray:${physics.raycastsPerFrame}`}
          sub={`Swept Casts: ${physics.shapeCastsPerFrame} · Pairs: ${physics.activeCollisionPairs}`}
        />
        <MetricTile
          label="Collision Guards"
          value={`Pen:${physics.penetrationCorrectionsTotal} Blk:${physics.blockedMovementsTotal}`}
          sub={`Ceil:${physics.ceilingStandupBlocksTotal} Bnd:${physics.worldBoundaryClampsTotal} CCD:${physics.tunnelingPreventedTotal} Veh:${physics.vehicleBuildingImpactsTotal}`}
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <input
          type="text"
          value={physicsBodyFilter}
          onChange={(e) => onChangeFilter(e.target.value)}
          placeholder="Filter bodies by ID, entityType, classification, shape, or layer..."
          className="flex-1 bg-[#0B0E11] border border-zinc-800 px-2 py-1 text-[10px] text-zinc-100"
        />
        <span className="text-[10px] text-zinc-400">Click row to inspect</span>
      </div>

      <div className="overflow-x-auto max-h-52 overflow-y-auto border border-zinc-800 bg-[#0B0E11]">
        <table className="w-full text-left border-collapse text-[10px]">
          <thead className="sticky top-0 bg-[#141920] text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="py-1 px-1.5">Body</th>
              <th className="py-1 px-1.5">Class / Shape</th>
              <th className="py-1 px-1.5">Layer</th>
              <th className="py-1 px-1.5">State</th>
              <th className="py-1 px-1.5">Speed</th>
              <th className="py-1 px-1.5">Contacts / Hit</th>
              <th className="py-1 px-1.5">Mass</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {physics.bodies
              .filter((b) => {
                if (!deferredPhysicsBodyFilter.trim()) return true;
                const q = deferredPhysicsBodyFilter.toLowerCase();
                return (
                  b.id.toLowerCase().includes(q) ||
                  b.entityType.toLowerCase().includes(q) ||
                  b.classification.toLowerCase().includes(q) ||
                  b.shape.toLowerCase().includes(q) ||
                  b.layerLabel.toLowerCase().includes(q)
                );
              })
              .map((b) => (
                <tr
                  key={b.id}
                  onClick={() => onSelectBody(b.id === selectedPhysicsBodyId ? null : b.id)}
                  className={`cursor-pointer hover:bg-zinc-900/80 ${
                    selectedPhysicsBodyId === b.id ? 'bg-purple-950/40' : ''
                  }`}
                >
                  <td className="py-1 px-1.5 font-semibold text-zinc-200">
                    <div>{b.id}</div>
                    <div className="text-[9px] text-zinc-500">{b.entityType.toUpperCase()}</div>
                  </td>
                  <td className="py-1 px-1.5">
                    <span className="text-cyan-300 font-bold">{b.classification}</span>
                    <div className="text-[9px] text-zinc-500">
                      {b.shape} ({b.dimensions})
                    </div>
                  </td>
                  <td className="py-1 px-1.5 text-zinc-300">{b.layerLabel}</td>
                  <td className="py-1 px-1.5">
                    <span
                      className={
                        b.physicalState === 'GROUNDED' || b.physicalState === 'STATIC'
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }
                    >
                      {b.physicalState}
                    </span>
                  </td>
                  <td className="py-1 px-1.5 text-zinc-200">{b.speed} m/s</td>
                  <td className="py-1 px-1.5">
                    <span className={b.contactCount > 0 ? 'text-amber-300 font-bold' : 'text-zinc-500'}>
                      {b.contactCount}
                    </span>
                    {b.lastCollisionId && (
                      <span className="text-[9px] text-zinc-400 ml-1">[{b.lastCollisionId}]</span>
                    )}
                  </td>
                  <td className="py-1 px-1.5 text-zinc-300">{b.massKg}kg</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {selectedPhysicsBody && (
        <div className="bg-[#141920] border border-purple-500/60 p-2.5 space-y-1 text-[10px]">
          <div className="flex justify-between font-bold text-purple-300">
            <span>
              PHYSICS BODY INSPECTOR: {selectedPhysicsBody.id} ({selectedPhysicsBody.entityType})
            </span>
            <button
              type="button"
              onClick={() => onSelectBody(null)}
              className="text-zinc-400 hover:text-zinc-200"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-zinc-300">
            <div>
              Class/Shape: {selectedPhysicsBody.classification} · {selectedPhysicsBody.shape}
            </div>
            <div>Dimensions: {selectedPhysicsBody.dimensions}</div>
            <div>Layer: {selectedPhysicsBody.layerLabel}</div>
            <div>Collides With: {selectedPhysicsBody.maskLabel}</div>
            <div>
              Pos: ({selectedPhysicsBody.x}, {selectedPhysicsBody.y}, {selectedPhysicsBody.z})
            </div>
            <div>
              Vel: ({selectedPhysicsBody.vx}, {selectedPhysicsBody.vy}, {selectedPhysicsBody.vz}) ·{' '}
              {selectedPhysicsBody.speed} m/s
            </div>
            <div>
              State: {selectedPhysicsBody.physicalState} · Mass: {selectedPhysicsBody.massKg}kg
            </div>
            <div>
              Contacts: {selectedPhysicsBody.contactCount} · Last Hit:{' '}
              {selectedPhysicsBody.lastCollisionId ?? 'None'}
            </div>
            <div>
              Last Normal: ({selectedPhysicsBody.lastNormalX}, {selectedPhysicsBody.lastNormalY},{' '}
              {selectedPhysicsBody.lastNormalZ})
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-36 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">
            Recent Surface Contacts ({physics.recentContacts.length})
          </div>
          {physics.recentContacts.length === 0 ? (
            <div className="text-[10px] text-zinc-500">No recent surface contacts recorded.</div>
          ) : (
            physics.recentContacts.slice(0, 12).map((c, idx) => (
              <div key={`${c.entityId}_${idx}`} className="text-[10px] py-0.5 border-b border-zinc-900">
                <span className="text-zinc-200 font-bold">{c.entityId}</span> →{' '}
                <span className="text-cyan-400">{c.colliderId}</span> ({c.colliderTag}) · n=(
                {c.normalX},{c.normalY},{c.normalZ}) pen={c.penetrationDepth}m
              </div>
            ))
          )}
        </div>

        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-36 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">
            Physics Warnings ({physics.physicsWarnings.length})
          </div>
          {physics.physicsWarnings.length === 0 ? (
            <div className="text-[10px] text-emerald-400">
              Zero physics overlap, tunneling, or boundary anomalies.
            </div>
          ) : (
            physics.physicsWarnings.slice(0, 10).map((pw) => (
              <div key={pw.id} className="text-[10px] py-0.5 border-b border-zinc-900">
                <span
                  className={
                    pw.classification === 'CONFIRMED'
                      ? 'text-red-400 font-bold'
                      : 'text-amber-300 font-bold'
                  }
                >
                  [{pw.classification}]
                </span>{' '}
                <span className="text-zinc-200 font-semibold">{pw.ruleId}</span> ({pw.entityId}):{' '}
                <span className="text-zinc-400">{pw.description}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
});
