import { type NextRequest, NextResponse } from "next/server";
import { LOCK_COOKIE, LOCKED_PAGE, siteLock } from "./server/site-lock.ts";

// Hides the pages until SITE_LOCK_KEY is removed; payments and APIs stay open. Visiting any page
// with ?key=<SITE_LOCK_KEY> once sets a cookie that shows the real site in that browser.
export function proxy(req: NextRequest) {
  const key = process.env.SITE_LOCK_KEY;
  const { pathname, searchParams } = req.nextUrl;
  const decision = siteLock(
    key,
    pathname,
    searchParams.get("key"),
    req.cookies.get(LOCK_COOKIE)?.value,
  );
  if (decision === "open") return NextResponse.next();
  if (decision === "unlock") {
    const clean = req.nextUrl.clone();
    clean.searchParams.delete("key");
    const res = NextResponse.redirect(clean);
    res.cookies.set(LOCK_COOKIE, key as string, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  }
  return new NextResponse(LOCKED_PAGE, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

// Static build files skip the check; the art and logos under /art and /logos do not.
export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
