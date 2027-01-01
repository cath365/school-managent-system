# A school's website on its own address

A school can buy its own address (a domain), such as sunriseschool.com. Its website in the system then opens there. Signing in stays on the system's own address, so nothing changes for staff and parents who already use it.

## Before the first school

`APP_URL` must be set in Vercel (Settings → Environment Variables, Production) to the system's own address, for example `https://school-managent-system-nine.vercel.app`, and the system redeployed. Until it is set, the address can't be saved. If the system itself moves to a new address one day, change `APP_URL` first, before you add the new address in Vercel.

## For each school

1. **The school buys the address** in the school's own name, with the school's email, and keeps the login. Turn on automatic renewal. You only need access to enter the records.
2. **In the system:** Platform → Schools → the school → *The school's own website address*. Type the address and save.
3. **In Vercel:** open the project, then Settings → Domains. Add the address and the same address with `www.` in front.
4. **At the company where it was bought:** enter exactly the records Vercel shows for that address. They can differ from one address to the next, so don't copy them from another school. Leave the email records (MX) alone, or the school's email stops.
5. **Wait, then press Check** on the school's page. It is often ready within an hour, and can take up to two days. Vercel makes the secure connection (https) by itself.

When Check says it works, the school sees the new address under *School website* and on its posters, and search engines are told it is the real one.

Search engines then find the school there: `https://<address>/sitemap.xml` lists that school's pages only, and this system's own list leaves them out. To see how the school does in Google, the school can add its address in Google Search Console.

## If something goes wrong

- **"doesn't lead anywhere yet":** the records aren't entered, or aren't known everywhere yet.
- **"opens another website":** the records still lead to the company's own page or an older website, or the address isn't added in Vercel.
- **"secure connection isn't ready":** wait an hour and press Check again.

## When an address ends or a school leaves

If the school doesn't renew its address, the address stops, but the website still opens at its usual one. Press Check, so the system stops showing the old address. When a school leaves, empty the address on its page and remove it in Vercel. The address belongs to the school, which can point it at another website.
