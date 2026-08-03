import { SetMetadata } from '@nestjs/common';
import { DashboardRole } from '@prisma/client';

export const ROLES_KEY = 'dashboard_roles';
export const Roles = (...roles: DashboardRole[]) => SetMetadata(ROLES_KEY, roles);
