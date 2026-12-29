import { route, administer } from '@/lib/carthing/service';
export const runtime = 'nodejs';
export const preferredRegion = 'iad1';
export const dynamic = 'force-dynamic';
export const POST = route(administer);
