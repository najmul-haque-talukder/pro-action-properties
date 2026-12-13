import { handleExpressRequest } from '../../../lib/expressBridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  return handleExpressRequest(request);
}

export async function POST(request) {
  return handleExpressRequest(request);
}

export async function PUT(request) {
  return handleExpressRequest(request);
}

export async function PATCH(request) {
  return handleExpressRequest(request);
}

export async function DELETE(request) {
  return handleExpressRequest(request);
}

export async function OPTIONS(request) {
  return handleExpressRequest(request);
}

export async function HEAD(request) {
  return handleExpressRequest(request);
}
