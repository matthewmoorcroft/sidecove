## What changed and why

## Review questions

Answer both, even with "no". They catch faults that live between this change and code it does not touch.

- Does this add a listener to an element that holds other interactive elements, or to one inside such an element? Which handler answers when both match? (Right-click menus register with `menus` in `src/sidebar/features/popups/panel-popups.js`; the innermost element answers.)
- Does this open something that floats over the panel (a menu, picker, popover)? Does it open through `popups`, and what closes it?

## End-to-end tests

CI no longer runs the end-to-end suite. Run `npm run test:e2e:local` on your machine and paste the line it prints that starts with `End-to-end tests:` here:

```
End-to-end tests: <commit>, <passed> passed, <failed> failed, <total> total, <date>
```

The PR's head must be the commit this line names, so a line that says "with uncommitted changes" does not count. If you push again, run the suite again and update the line.
