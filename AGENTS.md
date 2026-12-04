# JEJU:ON repository instructions

## Scope and source of truth
Read `JEJU_ON_SPEC.md` in full before implementing or changing features. It is the project requirements and acceptance specification. Preserve existing work, inspect the repository first, and document implementation decisions or blockers. Do not add booking, payments, coupons, or PDF/image export. Keep four core services, ten convenience functions, five user menus, and the admin dashboard.

## Implementation standards
- Build a polished, responsive Korean/English/Japanese experience with real functional controls, not a static mockup.
- Prioritize the connected itinerary creation, editing, map, sharing, review, and analytics flow. Persist user/community data on a server-backed store; localStorage alone is not multi-user functionality.
- Keep deterministic recommendation/constraint logic testable, with optional LLM only when configured. Do not fabricate places, route metrics, weather, congestion, data sources, reviews, or AI learning claims.
- Distinguish verified/live/cached/estimated/demo/unknown data and show provenance and timestamps. Demo must run without paid or external API credentials. Do not automatically mix demo and live data.
- Check official API docs, permission, attribution, and license before integration. Never expose private API keys, auth tokens, or personal travel data. Do not sign up, deploy publicly, or incur costs without user approval.
- Enforce ownership and administrator privileges on the server/DB, not only in UI. Keep personal trips private and sanitize public snapshots.
- Run lint, typecheck, tests, and production build; verify key browser flows, mobile layout, accessibility, and i18n. Report failures and not-run tests honestly.
- Maintain README and docs listed in the specification. Update the implementation plan, feature status, and test report as work progresses.
