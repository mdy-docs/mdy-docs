# portmoorowie.org.au

The [Port Moorowie](https://portmoorowie.org.au) web site, as an mdy site.

```sh
node bin/mdy.js dev portmoorowie      # http://localhost:4321, reloads on save
node bin/mdy.js build portmoorowie    # writes portmoorowie/dist, ready to deploy
```

Run both from the repository root.

| To change               | Edit                                             |
| ----------------------- | ------------------------------------------------ |
| A page                  | `pages/<name>.mdy`; a new file is a new page     |
| Newsletters             | `data/newsletters.yaml`, newest first            |
| Photo albums            | `data/gallery.yaml`                              |
| The history timeline    | `data/history.yaml`                              |
| The menu, site title    | the top of `main.mdy`                            |
| Header, footer          | `components/base.mdy`                            |
| Colours, fonts, spacing | `static/style.css`                               |

## Photos and PDFs

These are still served by the WordPress site. Pages refer to them as
`/uploads/…`, and `uploads:` at the top of `main.mdy` says where that is.

Before WordPress is turned off, copy its `wp-content/uploads/sites/5/` folder to
`static/uploads/` and set `uploads: /uploads`.
