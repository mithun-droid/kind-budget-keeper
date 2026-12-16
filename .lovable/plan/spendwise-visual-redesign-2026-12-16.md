# SpendWise visual redesign

## Outcome

Give SpendWise a more professional, cohesive finish across the dashboard, expense entry, reports, family views, settings, and sign-in while preserving the existing color palette and app behavior. Keep the experience mobile-first, with a more spacious and deliberate desktop layout. Reduce decorative emoji use while retaining meaningful category and status markers.

## Build order

1. Refine the shared visual foundation in `src/styles.css`: keep the current color values unchanged, and improve consistent spacing, type hierarchy, card depth, borders, focus states, and subtle transitions.
2. Rework the home dashboard hierarchy: make the remaining budget the clear focal point, organize spent/budget figures and forecasts, and give insights, recent expenses, and family budgets cleaner grouping. Keep Add Expense prominent and improve the fixed navigation's clarity.
3. Polish the two-step expense-entry sheet so the amount keypad, progress, category choices, receipt scan, and recurring controls feel intentional and easy to follow without changing their actions.
4. Apply the same visual language to family dashboards and creation/edit dialogs, reports, settings/recurring management, and authentication screens. Preserve existing invitations, account flows, and equal family permissions.
5. Check the key screens on mobile and desktop, including modal states and navigation, and confirm the palette and existing interactions remain intact.

## Technical details

- Presentation-only changes to the existing route and UI files, with shared style refinements in `src/styles.css`.
- Keep existing data, sign-in, budget validation, expense-saving, receipt scanning, and recurring-expense logic unchanged; no database or integration changes.
- Retain the current semantic color tokens and chart/category colors. Use existing icons or simple consistent line icons instead of adding decorative emoji.
- Check dashboard, family, report, auth, and expense-entry screens in the running preview at mobile and desktop sizes.
