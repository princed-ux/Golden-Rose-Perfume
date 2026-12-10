
import {
  GET as getCatalogueMigration,
  POST as postCatalogueMigration,
} from "./service";

/*
 * Preserve the existing website migration endpoint.
 *
 * The shared service retains its original staff
 * authorization, same-origin protection, validation,
 * private storage and import processing.
 */

export async function GET(request: Request) {
  return getCatalogueMigration(request);
}

export async function POST(request: Request) {
  return postCatalogueMigration(request);
}
