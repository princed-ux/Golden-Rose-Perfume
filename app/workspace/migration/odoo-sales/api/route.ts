
import {
  GET as getHistoricalSales,
  POST as postHistoricalSales,
} from "./service";

/*
 * Preserve the existing authenticated website
 * historical sales migration endpoint.
 */

export async function GET() {
  return getHistoricalSales();
}

export async function POST(request: Request) {
  return postHistoricalSales(request);
}
