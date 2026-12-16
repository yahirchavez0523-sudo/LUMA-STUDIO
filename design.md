# Luma Studio — design system

Luma is a boutique Hot Pilates, Barre, Pilates Mat and Functional studio in
Zibatá, Querétaro. Slogan: *Where movement transcends.* Two surfaces share
one database: the **member app** (phone-first, bottom navigation) and the
**studio panel** (`#admin`, wide, for admin, reception and instructors).
Read this before touching `src/client/`; fix this file and the code together.

## 1. Principles

1. **Calm, warm, unhurried.** Ivory paper, espresso ink, olive for the one
   thing you can do next. Nothing shouts; there is one primary button per view.
2. **The room is the picture.** Every class shows its twelve places as twelve
   small mat dots (`SpotDots`): filled sand for taken, open ring for free,
   olive for yours. This is the app's signature; nothing else is decorative.
3. **Hairlines, not cards.** Lists are rows separated by `--bay-border-hair`.
   A raised surface (`--bay-bg-surface` + `--bay-shadow-pop`) is only for
   sheets and menus.
4. **Serif for moments, sans for work.** Cormorant Garamond sets screen
   titles, class times, plan names and the wordmark; everything you read or
   tap is ABC Normal. No all-caps labels, no eyebrows above headings, no
   middle-dot meta strings, no arrows appended to buttons.
5. **Booking is a small ceremony.** Confirming a place fills your dot, a soft
   ring breathes once, `haptic('success')` and `chime()` play
   (`src/client/lib/feel.ts`; silent under reduced motion or with sounds off).
   That is the only orchestrated motion; screens fade in once on tab change.
6. **Rules said plainly, before they bite.** The 32-hour booking window, the
   12-hour free cancellation and credit expiry appear right where the
   decision is made, in one sentence each, read from `member.studio`.

## 2. Foundations

Tokens live in `src/client/styles/tokens.css` (light only; `index.html` pins
`data-theme="light"`). Never hard-code a colour in a component.

| Name            | Hex       | Token                                              |
| --------------- | --------- | -------------------------------------------------- |
| Espresso Brown  | `#3D352F` | `--bay-text` (ink)                                 |
| Warm Ivory      | `#F6F1E7` | `--bay-bg-canvas`; `--bay-text-on-accent`          |
| Ivory surface   | `#FBF8F2` | `--bay-bg-surface` (sheets, tab bar, inputs)       |
| Olive Luma      | `#7A8060` | `--bay-accent` (primary action, selection, yours)  |
| Soft Sage       | `#A8AE91` | `--luma-sage` (open places, quiet highlights)      |
| Natural Sand    | `#D5C5AE` | `--bay-border-strong`, `--luma-sand` (taken places)|

Secondary text `--bay-text-2/3`, status pairs `--bay-ok/warn/err/info-*`
only through `Alert`. Type: `--bay-font-serif` (Cormorant Garamond 500,
italic 400 for the slogan) and `--bay-font-sans`. Scale: 34 screen title
(serif), 24 sheet title (serif), 22 class time (serif), 15 class name/body,
13 secondary, 12 fine print. Serif text gets line-height 1.15 for display;
body 1.5. Radii: pills for chips and day pills, `--bay-r-md` for inputs and
buttons, 20px top corners for sheets.

## 3. Layout

- **Member app** (`App.tsx`): a 520px column centred on the page. Top: the
  "LUMA" wordmark (the one tracked uppercase element; it is the logo) and the
  italic slogan. Middle: the active screen, scrolling. Bottom: a five-tab bar
  (Schedule, Bookings, Plan, Club, Profile), lucide icons at 20.
- Screens open with a serif title and at most one line of rules, then
  content. Left-aligned throughout; centre only empty states.
- **Studio panel** (`admin/AdminPanel.tsx`, `#admin`): full width, a 232px
  left rail with the wordmark, sections and the signed-in role, content up to
  1200px. Tables are hairline rows; forms open in a centred `Sheet
  variant="dialog"`. Below 760px the rail becomes a horizontal scroller.

## 4. Building blocks

### 4.1 `src/client/ui/`

Everything from the starter (`Button`, `TextInput`, `TextArea`, `Alert`,
`Skeleton*`, `Text`, `EmptyState`, `ErrorBoundary`, `ImagePlaceholder`, …)
plus:

| Component  | Use                                                                 |
| ---------- | ------------------------------------------------------------------- |
| `Sheet`    | Bottom sheet (member) or centred dialog (admin). Escape/tap-out close |

### 4.2 Member-specific (`src/client/member/`)

| Component  | Use                                                                  |
| ---------- | -------------------------------------------------------------------- |
| `SpotDots` | Twelve-place capacity row: `capacity`, `taken`, `mine` (count)        |

### 4.3 Helpers (`src/client/lib/`)

`format.ts` (studio-timezone dates, MXN money, payment method labels),
`feel.ts` (`haptic`, `chime`, sound preference), `errors.ts` (`errorText`).

### 4.4 Icons and images

lucide-react only, explicit `size`, never emoji. Photography is generated
once into `public/` (studio light, linen, olive branches, bodies in motion
seen softly, never faces close-up); until then `ImagePlaceholder`.

## 5. Rules

CSS modules only; react-aria data attributes for states; tokens for colour.
Every async action shows `loading`; every list has an `EmptyState` that says
what to do; every destructive action confirms in a `Sheet`; errors are an
`Alert` beside the thing that failed, using the server's sentence. Sentence
case, verbs on buttons, no exclamation marks.

## 6. Surfaces

### Schedule
Hero photo, title, 7-day pill row (Today + six days), room chips. Each class
row: serif start time and duration in a left column; class name, room and
instructor; `SpotDots`; and one action: Book, Join waitlist, "Opens Tue
7:00 am", or Booked (tap to manage). Tapping Book opens a sheet: class
details, who it's for (me / a guest by name), the credit it uses and the
cancellation rule, then Confirm. Success plays the booking ceremony.

### Bookings
Upcoming (check-in when the window is open, cancel with confirmation that
warns when it's inside 12 hours), Waiting lists with position, and Past
with attended / no-show / late cancel marks.

### Plan
Active plan: serif name, credits left of total as a slim olive bar, expiry,
held carryover credits. A renew prompt near expiry. Free first class claim.
Catalogue of plans with price (or "Price to be announced"), choose a payment
method, then instructions (transfer details, pay at reception, 5% cash
discount). Pending plans with cancel. Payment history and invoice request.

### Club
Luma Club events (walks, runs, outdoor Pilates, gatherings, collaborations)
with RSVP; the pre-opening interest list and the founding membership offer.

### Profile
Name and phone (first-run onboarding), notifications, sound preference, and
a link to the studio panel for staff.

### Studio panel
Today, Schedule (week grid, create recurring classes, edit, cancel, roster
with check-in), Members (search, detail, grant plan, adjust credits),
Payments (pending queue, confirm/reject), Invoices, Plans & promotions,
Rules (settings), Rooms & classes, Staff roles, Club & interest list.
Instructors see only Today and their own classes.
