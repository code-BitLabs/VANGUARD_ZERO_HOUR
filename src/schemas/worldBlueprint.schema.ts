import { z } from 'zod';

export const ImpactSurfaceMaterialSchema = z.enum([
  'concrete',
  'metal',
  'wood',
  'asphalt',
  'sand',
  'mud',
  'glass',
  'industrial',
]);
export type ImpactSurfaceMaterial = z.infer<typeof ImpactSurfaceMaterialSchema>;

export const SustainmentStationKindSchema = z.enum([
  'ammo_crate',
  'med_armor_station',
  'vehicle_service_bay',
]);
export type SustainmentStationKind = z.infer<typeof SustainmentStationKindSchema>;
