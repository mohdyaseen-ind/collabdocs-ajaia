# DESIGN_RULES.md — CollabDocs Material UI Design System

Every UI subagent and contributor MUST follow these rules. No exceptions.

---

## 1. Zero AI Gimmicks & Restrained Visual Tone
- **NO AI/magic iconography:** Never use `AutoAwesome`, `Sparkle`, `Bolt`, `Rocket`, `Stars`, `Magic`, `Psychology`, `Emoji*`, or decorative sparkles anywhere.
- **NO emojis** in headings, buttons, badges, empty states, alerts, or tooltips.
- **NO gradients, glassmorphism clutter, neon tints, or floating decorative blobs.** Keep surfaces calm, flat, and crisp like Google Docs / Google Workspace.
- **Literal product icons only** (e.g., `GroupOutlined` for demo accounts/collaborators, `DescriptionOutlined` for documents, `HistoryOutlined` for version history, `ChatBubbleOutlineOutlined` for comments).

---

## 2. Single Unified Icon Family (`@mui/icons-material`)
- Use **only** tree-shakable path imports from `@mui/icons-material/<Name>`.
- **Standardize on `*Outlined` variants consistently** across all components (NEVER use `*Rounded`, `*TwoTone`, or `*Sharp` variants).
  - *Exception:* Only use a base (unsuffixed) icon if an `*Outlined` variant genuinely does not exist in `node_modules/@mui/icons-material/`.
  - Note: In `@mui/icons-material@9.6.0`, standard action/editor icons (including `Send`, `Check`, `Close`, `Replay`, `History`, `Restore`, `Search`, `ArrowBack`, `ArrowForward`, `KeyboardArrowDown`, `Undo`, `Redo`, `FormatBold`, `FormatItalic`, `FormatUnderlined`, `FormatListBulleted`, `FormatListNumbered`, `FormatQuote`, `Code`, `HorizontalRule`, `Subject`, `Refresh`, `Logout`, `Share`, `WarningAmber`) all publish `*Outlined.js` variants — always import the `*Outlined` path.
  - Always verify the imported file exists in `node_modules/@mui/icons-material/` before finishing.
- **Icon sizing:** `fontSize="small"` (`20px`) or explicit `sx={{ fontSize: 16 | 18 | 20 }}` matching text height.

---

## 3. Pure Material UI v9 Discipline
- Use **MUI components exclusively** (`Box`, `Container`, `Grid`, `Stack`, `Paper`, `Card`, `CardActionArea`, `AppBar`, `Toolbar`, `Button`, `IconButton`, `Tooltip`, `Chip`, `Alert`, `Dialog`, `Drawer`, `Tabs`, `Tab`, `Menu`, `MenuItem`, `TextField`, `FormControl`, `InputLabel`, `InputBase`, `Select`, `Divider`, `List`, `ListItem`, `Skeleton`, `CircularProgress`, `Typography`, `Avatar`, `AvatarGroup`, `Badge`).
- **Allowed non-standard exceptions:**
  - Native `<button className="toolbar-btn">` inside `EditorToolbar.tsx` (`role="toolbar"` + `focusgroup="toolbar wrap"` roving-tabindex semantics).
  - Tiptap's ProseMirror editor surface (styled in `src/index.css`).
  - Semantic `<label>` / `<input type="file">` inside `ImportDropzone.tsx` for native file picking.
  - `sr-only` `<p role="status">` (or `<Box component="span" role="status">`) live regions for screen-reader announcements.
  - MUI `InputBase` for the borderless inline document title input in `DocumentPage.tsx`.
- Use `sx` strictly (no deprecated system shorthand props on `Box`/`Stack`).
- Use `slotProps` on standard MUI components (never deprecated `InputProps`, `PaperProps`, `SelectProps`).
  - *Select note:* Keep `inputProps` on MUI `<Select>` for its hidden native input (e.g., `inputProps={{ 'aria-label': ... }}`); no `slotProps.input` replacement is needed on `<Select>`.
- Zero Tailwind classes, zero inline SVG drawings (other than MUI icons and the favicon in `index.html`).

---

## 4. Palette, Surfaces & Elevation
All colors come from `src/theme.ts`:
- Canvas background: `#F8F7F4` (`background.default`)
- Elevated / paper surfaces: `#FFFFFF` (`background.paper`)
- Hairline borders: `#E5E3DC` (`divider`) — prefer `Paper variant="outlined"` with `elevation={0}` over drop shadows.
- Primary ink: `#18181B` (`text.primary`)
- Secondary ink: `#57534E` (`text.secondary`)
- Single brand accent: `#1D4ED8` (`primary.main`), hover `#1E40AF`, soft `#EFF6FF`
- Semantic status only: saved `#15803D`, warning/conflict `#B45309`, destructive `#B91C1C`

---

## 5. Geometry & Component Hierarchy
- **`shape.borderRadius` scale:** `src/theme.ts` sets `shape.borderRadius: 10`. Because numeric `sx.borderRadius` values multiply by `theme.shape.borderRadius`, override radii explicitly as px strings — e.g., `sx={{ borderRadius: '12px' }}`, `sx={{ borderRadius: '14px' }}`, or `sx={{ borderRadius: '999px' }}`.
- Buttons: `borderRadius: 8` (in theme override, i.e., `8px`), `textTransform: 'none'`, `disableElevation`, `fontWeight: 600`.
- Cards / Papers: `'12px'`; Dialogs: `'14px'`.
- Chips / Avatars: pill (`'999px'`) or circle; keep badges quiet (`size="small"`, subtle tinted bg, never loud solid neons).
- **One primary (`variant="contained"`) CTA per view/region** (e.g., `New document` on `/`, `Share` on `/doc/:id`). Secondary actions use `variant="outlined"` or `variant="text"`.
- Editor toolbar uses crisp flat toggles styled via `[aria-pressed="true"]` (not colored solid pills).

---

## 6. Accessibility & Forms
- Every `<input>`, `<textarea>`, and MUI `<Select>` must have an explicit, unique **`id` and `name`**, plus an accessible label.
  - For visually hidden labels on outlined MUI `<Select>` controls, **do NOT use `<InputLabel className="sr-only">`** (it leaks/clips the outlined border notch); use `inputProps={{ 'aria-label': ... }}` instead. Use a visible `<InputLabel>` + `labelId` + `label` whenever a visible label is shown.
- Icon-only buttons need `aria-label` + MUI `Tooltip` (wrap disabled buttons in `<span>` inside `Tooltip`).
- Destructive confirmations put `autoFocus` on **Cancel**.
- Keep IME-safe Enter checks (`event.isComposing || event.keyCode === 229`) on inline rename, share, and snapshot inputs.
- Keep `aria-readonly="true"` on read-only editors and `role="status"` live regions for save/copy/export/comment/snapshot announcements.
- Preserve `@media print` (`.no-print`, `.print-paper`, `.print-title`) so Save-as-PDF stays spotless.
