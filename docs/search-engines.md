# Found by search engines

Google, Bing and the others find the site by themselves, in days or weeks. What the app does for that:

- `/sitemap.xml` lists every public page: the home page in English, French (`/fr`) and Swahili (`/sw`), the page for schools in Zambia (`/zambia`, in English), sign up, sign in, the legal pages, and the website of every school that has written something on it, with its public news. A school whose time has ended, or with an empty website, is not in it. Nor is the demo school: schools named in `UNLISTED` (`src/lib/seo.ts`) stay open to anyone with the link, but their pages are marked `noindex`.
- `/robots.txt` lets search engines read those and keeps them out of the signed-in pages, which are also marked `noindex`.
- Every public page says what it is about, its one true address, its other languages, and the picture shown when someone shares it. `src/lib/seo.ts`

Others abroad are called SchoolDesk too, so the public pages add the country to the name: `publicName` in `src/lib/seo.ts`. Inside the system, and in the text of the terms, it is the name from **Platform → Settings**.

The address is `APP_URL`, so set it on the live site. With a domain of your own, set `APP_URL` to it.

## Tell Google (once)

Google has no other way to be told. It needs the site owner's own Google account.

1. Open [Google Search Console](https://search.google.com/search-console) and sign in.
2. Choose **URL prefix**, type the site's address, press **Continue**.
3. Choose **HTML tag**. It shows `<meta name="google-site-verification" content="...">`. Put what stands between the quotes of `content` in Vercel as `GOOGLE_SITE_VERIFICATION`, and redeploy.
4. Press **Verify**. Then open **Sitemaps**, type `sitemap.xml`, press **Submit**.
5. Optional: **URL inspection**, type the home page's address, press **Request indexing**.

`BING_SITE_VERIFICATION` and `YANDEX_SITE_VERIFICATION` do the same for Bing Webmaster Tools and Yandex Webmaster.

## Tell Bing and the others

`node scripts/indexnow.mjs https://your-site` tells Bing, Yandex, Naver, Seznam and others which pages there are, without an account. DuckDuckGo and Yahoo show Bing's results. Run it again after big changes.

## Test

Start the app on fresh demo data and run `node tests/search.mjs <url>`.
