---
title: Waiting page
description: What shoppers see while a database update runs, and how to change its colours, wording and language, or replace it with a page of your own.
---

# Waiting page

With [traffic hold](./traffic-hold.md) on, a shopper who opens a page while a deploy is updating the database gets a waiting page. It says the site is being updated, shows roughly how long is left, and loads the page they asked for by itself when the update is over.

The page says nothing about which step of the deploy is running.

This page describes agent releases after 0.18.0. Up to 0.18.0 the page is dark blue, in English, and cannot be changed.

## The built-in page

With nothing set, the page is dark with an orange spinner. It is worded in the visitor's browser language where the agent has a translation, and in English otherwise.

| Language | Code |
|---|---|
| English | `en` |
| German | `de` |
| French | `fr` |
| Spanish | `es` |
| Italian | `it` |
| Dutch | `nl` |
| Polish | `pl` |

The language comes from the browser's `Accept-Language` header, not from the store view. A German store opened in a browser set to English shows the English page. Use the fallback language below to decide what everyone else sees.

The line with the time left reads "About 40 seconds left", rounded to five seconds, "About 2 minutes left" above 90 seconds, and "Almost done" in the last ten seconds or when the update runs past its [forecast](./migration-intelligence.md).

## Colours, language and wording

Open the environment, choose **Edit**, then the **Waiting page** tab. Every field is optional. Changes apply from the next deploy.

| Setting | What it does | Built-in |
|---|---|---|
| Background | Page background, as a hex colour | `#0A0A0B` |
| Text | Heading and message colour | `#FAFAFA` |
| Accent | Spinner colour | `#F97316` |
| Fallback language | Language used when the browser asks for one the page does not have | `en` |
| Your own wording | A heading and a message per language | The agent's wording |

Notes:

- **Colours are checked together.** The dashboard refuses a text colour that cannot be read on the background. If you set a light background, set a dark text colour with it.
- **A blank wording field keeps the agent's wording.** You can change the heading alone.
- **You can add a language the agent does not have.** It needs both a heading and a message. The line with the time left is not shown in that language, because the agent has no wording for it.
- **The tab has a preview.** It shows the page in each language as you type.

## A page of your own

For full control of the design, put an HTML file on the host:

```
<deploy path>/shared/orbit/waiting.html
```

The agent serves that file as it is, in place of the page above. For a language of its own, add a file named after the two-letter code beside it:

```
<deploy path>/shared/orbit/waiting.de.html
<deploy path>/shared/orbit/waiting.fr.html
```

Which file a visitor gets:

1. The file for the first browser language that has one.
2. Otherwise `waiting.html`.
3. Otherwise the file for the fallback language.
4. Otherwise the built-in page, with your colours and wording.

Rules for the file:

- **Keep everything inside it.** Put styles in a `<style>` element and images in as data URIs. A request for a separate stylesheet or script may get the waiting page too.
- **At most 512 KB, UTF-8.** A larger, empty or unreadable file is ignored and noted in the agent's log.
- **It is read at the start of each deploy.** Edit the file at any time; the next deploy picks it up.
- **Do not name the deploy step.** The page is public.

### Reloading

The page has to find out when the update is over. If your file does not mention `/__orbit/status`, the agent adds a small script that reloads the page at that moment, so a plain HTML file works.

To show the time left yourself, poll the endpoint:

```html
<p id="left"></p>
<script>
  (function () {
    function tick() {
      fetch('/__orbit/status', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (s) {
          if (!s.holding) { location.reload(); return; }
          if (s.remainingSecs != null) {
            document.getElementById('left').textContent =
              s.remainingSecs < 10 ? 'Almost done' : 'About ' + s.remainingSecs + ' seconds left';
          }
          setTimeout(tick, 2000);
        })
        .catch(function () { location.reload(); });
    }
    setTimeout(tick, 1500);
  })();
</script>
```

`/__orbit/status` returns two fields:

| Field | Meaning |
|---|---|
| `holding` | `true` while the update is running. Reload the page when it turns `false`. |
| `remainingSecs` | Seconds left by the forecast, or `null` when there is no forecast. `0` when the update runs past it. |

## What is not built yet

- **Language by store view.** The page follows the browser's language. Reading each store view's locale from Magento is planned.
- **A logo field.** Use a page of your own for a logo.
