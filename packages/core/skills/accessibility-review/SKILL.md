---
name: accessibility-review
version: 1.0.0
description: "Static WCAG review of markup and focus logic when a reviewer cannot change files or drive a browser."
trigger: "Read-only accessibility review or preparing assistive technology checks."
required-capabilities: [filesystem.read]
required-tools: []
---

# Static accessibility review

Trace each interactive state, including loading, errors, dialogs and dismissed content. For each control record the element, accessible name source, associated description, role, value and disabled or expanded state. Prefer native controls. Flag conflicting ARIA or missing associations with source locations.

Walk the intended tab sequence in source order. Check that opening and closing a dialog moves and restores focus, and that keyboard actions have parity with pointer actions. Check labels, error announcements, meaningful alternatives and whether styling depends solely on color.

Return evidence, user impact, WCAG criterion and a proposed repair per finding. Label unobserved behavior explicitly. Hand off a keyboard path, expected announcements, contrast pairs and zoom checks for rendered verification. Never infer actual assistive technology output from markup alone.
