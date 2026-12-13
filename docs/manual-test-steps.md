# Manual test steps

**Status: not done.** Nobody has walked through these steps by hand yet. The
automated suites cover the same flows (see "What is automated" at the end),
but a person should run through this list once in a real browser before the
first deploy, with JavaScript both on and off.

## Before you start

1. Install and build:
   ```sh
   npm run setup                       # submodule, edge library, npm ci
   cp .dev.vars.example .dev.vars      # ADMIN_TOKEN=local-admin-token-change-me
   npm run build
   npm run db:migrate:local
   npm run db:seed:local               # 7 approved, 2 pending, 1 rejected
   npx wrangler dev --port 8787
   ```
2. Open http://localhost:8787 in a browser. Keep the browser's developer tools
   open on the Network tab.

   On staging, use https://qg-application.staging.grandkru.com instead and
   sign in with the staging admin token (`QG_STAGING_ADMIN_TOKEN`). Staging
   starts empty apart from rows the conformance suite leaves (titles end in a
   run id), so submit a few resources first.

## Directory (`/`)

3. Load `/`.
   **Expected:** the heading "Resource directory", a search form with "Search"
   and "Kind", the line "7 resources listed." and seven cards. The newest
   approved resource ("Peer Support Circle") comes first. "Gender-Affirming
   Clothing Swap", "Sliding-Scale Therapy Practice" and "Spam listing" are
   not listed.
4. Press Tab once on a fresh load.
   **Expected:** a "Skip to main content" link appears. Press Enter, then Tab:
   focus lands on the Search box.
5. Type `clinic` in Search and press Search.
   **Expected:** the address becomes `/?q=clinic`, the line reads "1 resource
   match your search." and only "Capital Region Trans Health Clinic" shows.
6. Clear Search, choose Kind "Legal" and press Search.
   **Expected:** only "Pride Legal Aid Desk"; the Kind box keeps "Legal".
7. Search for `zzzz`.
   **Expected:** "0 resources match your search." and "No resources found.
   Suggest one." with a link to `/submit`.

## Detail (`/resources/:id`)

8. From the directory, open "Capital Region Trans Health Clinic".
   **Expected:** its title as the page heading, kind, location, the
   description, and an external link to `https://example.org/clinic` that
   opens with `rel="nofollow noopener noreferrer"`.
9. Change the address to `/resources/00000000-0000-0000-0000-000000000000`.
   **Expected:** status 404 and a "Not found" page with the site header and a
   way back to the directory.
10. Open the detail page of a pending resource while signed out (copy its id
    from the admin queue in step 20, then sign out first).
    **Expected:** 404, the same as an unknown id. Nothing reveals that it exists.

## Submit (`/submit`)

11. Open `/submit`.
    **Expected:** fields Title, Kind, Location (optional, with the hint "City,
    region or \"Online\"."), Link (optional), Description (optional) and the
    button "Send for review". Every field has a visible label.
12. Type `ab` in Title, leave Kind empty, type `http://x` in Link and press
    "Send for review".
    **Expected:** status 400, a "There is a problem" box at the top that gets
    focus, listing "Title must be at least 3 characters.", "Choose a kind."
    and "Link must start with https://."; each item links to its field;
    each field shows its error next to it; what you typed is still there.
13. Click "Choose a kind." in the error box.
    **Expected:** focus moves to the Kind box.
14. Fix the form (Title "Manual test clinic", Kind "Medical", Link
    `https://example.org/manual`) and press "Send for review".
    **Expected:** a redirect to `/submit/thanks` with "Thank you" and a note
    that a volunteer checks every submission. The directory does not list it.
15. Turn JavaScript off in the browser and repeat steps 12 and 14.
    **Expected:** the same results; the page reloads instead of updating in
    place. (The form posts to the server either way.)

## Admin sign-in (`/admin/login`)

16. Signed out, open `/admin`.
    **Expected:** a redirect to `/admin/login?next=%2Fadmin` with the heading
    "Admin sign-in" and one "Admin token" field.
17. Enter a wrong token and press "Sign in".
    **Expected:** status 401, "That admin token was not accepted." and no
    cookie set.
18. Open `/admin/login?next=https://evil.example/` and sign in with the right
    token (`local-admin-token-change-me`).
    **Expected:** you land on `/admin`, not on the other site.
19. In developer tools, look at the `qg_admin` cookie.
    **Expected:** HttpOnly, SameSite=Strict, Max-Age 8 hours, path `/`, not
    Secure on plain http (it is Secure on https). Its value is signed data, not
    the token.

## Admin queue (`/admin`)

20. Signed in, open `/admin`.
    **Expected:** the heading "Review queue", tabs "Pending", "Approved",
    "Rejected" with "Pending" marked as the current page, and the pending
    items including "Manual test clinic", each with "Approve" and "Reject".
21. Press "Approve" on "Manual test clinic".
    **Expected:** a redirect back to the pending tab with the notice
    `Approved “Manual test clinic”.`; it is gone from Pending and shows under
    Approved; the public directory lists it; reloading the page does not
    approve anything twice.
22. Press "Reject" on "Sliding-Scale Therapy Practice".
    **Expected:** the notice `Rejected “Sliding-Scale Therapy Practice”.`; it
    shows under Rejected and never in the directory.
23. Open the detail page of the rejected item while signed in.
    **Expected:** the page shows, with "Status: rejected. Only admins can see
    this page."
24. In a second tab, open the pending queue, approve an item in the first tab,
    then press Reject on the same item in the second tab.
    **Expected:** status 409, "Already decided".
25. Press "Sign out".
    **Expected:** back on the directory; `/admin` asks for the token again; the
    `qg_admin` cookie is gone.

## API on the same Worker

26. Run the conformance suite against the running Worker:
    ```sh
    cd vendor/hub-framework/conformance/runner && npm ci
    ADMIN_TOKEN=local-admin-token-change-me node bin/conformance.ts \
      --base-url http://localhost:8787 --cases ../cases --report report.json
    ```
    **Expected:** `# passed 9, failed 0`.
27. `curl -i http://localhost:8787/api/resource -H "Cookie: qg_admin=<value from step 19>"`
    with `?status=pending`.
    **Expected:** the cookie does not authorize the API; pending items stay
    hidden unless `Authorization: Bearer <token>` is sent.

## Accessibility spot checks

28. Zoom to 200% and use a 320 px wide window.
    **Expected:** no horizontal scrolling, nothing cut off.
29. With a screen reader (VoiceOver or NVDA), submit the invalid form in
    step 12.
    **Expected:** the error box is announced; each field announces its error.
30. Search in the directory with a screen reader running.
    **Expected:** the result count is announced (it is a polite live region).

## What is automated

- Steps 3, 5–9, 11–12, 14, 16–23, 25–27: `npm run test:e2e` (HTML-level, against
  `wrangler dev` and local D1) plus the conformance suite.
- Steps 4, 12–13 (with JavaScript), 14, 16, 21 and axe WCAG 2.1 AA scans:
  `npm run test:browser` (Playwright, CI only; not run where this was built).
- Steps 10, 15, 24, 28–30 are manual only, or covered at a lower level
  (step 24 in the integration tests, step 10 in unit tests).
