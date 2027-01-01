import { PosterStudio } from "@/components/poster-studio";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { OCCASIONS, POSTER_GROUPS, POSTER_LAYOUTS, POSTER_PALETTES, POSTER_SIZES, POSTER_TYPES } from "@/lib/posters";
import { liveDomain } from "@/lib/site-data";
import { siteUrl } from "@/lib/social";
export const metadata = { title: "Social media posters" };

export default async function Posters() {
  const ctx = await requireSchool(guard("posters")); const { t, school: x } = ctx;
  const site = x.website?.trim() || liveDomain(x) || `${await siteUrl()}/s/${x.slug}`; const web = site.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const contact = [x.phone, x.email, web].filter(Boolean).join("  ·  ");
  const tr = (o: Record<string, { label: string }>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v.label)]));
  return <><Head title={t("Social media posters")} />
    <p className="muted">{t("Choose a design, change the words and download a picture to post on Facebook, WhatsApp or Instagram. Your school's name, logo and contacts are already on it.")}</p>
    <PosterStudio school={{ name: x.name, motto: x.motto ?? "", logo: x.logoId ? `/files/${x.logoId}` : null, contact, key: ctx.sid, year: Number(ctx.today.slice(0, 4)) }}
      w={{ occasions: Object.fromEntries(OCCASIONS.map((o) => [o.key, t(o.name)])), groups: Object.fromEntries(Object.entries(POSTER_GROUPS).map(([k, v]) => [k, t(v)])), layouts: tr(POSTER_LAYOUTS), palettes: tr(POSTER_PALETTES), types: tr(POSTER_TYPES), sizes: tr(POSTER_SIZES),
        hints: Object.fromEntries(Object.entries(POSTER_SIZES).map(([k, v]) => [k, t(v.hint)])),
        t: { search: t("Search, for example sports or Christmas"), size: t("Size"), occasion: t("Occasion"), all: t("All"), designs: t("designs"), none: t("No design matches your search."), recent: t("Your recent posters"), back: t("All designs"),
          words: t("Words"), wordsHint: t("Leave a box empty to leave it off the poster."), kicker: t("Small line on top"), title: t("Headline"), accent: t("Flowing line"), body: t("Details"), bodyHint: t("Put each point on its own line."), when: t("Date and time"), where: t("Place"), cta: t("Button"), contact: t("Contacts at the bottom"), reset: t("Put back the original words"),
          look: t("Look"), design: t("Design"), lettering: t("Lettering"), colours: t("Colours"), own: t("Your own colour"), showLogo: t("Show the school's logo"), noLogo: t("Your school has no logo yet, so its initials are used. Add your logo in Settings."), icon: t("Picture for the occasion"),
          photo: t("Photo"), photoHint: t("This design has a place for a photo. Until you add one, a pattern is shown."), photoOther: t("Choose a design with a photo, such as Photo and panel or Arch window, to show a photo."), addPhoto: t("Add a photo"), changePhoto: t("Change photo"), removePhoto: t("Remove photo"), zoom: t("Zoom"), across: t("Left and right"), down: t("Up and down"),
          private: t("Ask parents before you show a child's face. Your photo stays on this device: nothing is uploaded."), loading: t("Getting the letters ready…"), download: t("Download picture"), share: t("Share"), saved: t("The picture is in your downloads. Post it on Facebook, WhatsApp or Instagram."), failed: t("The picture could not be made. Try again."), notPicture: t("Choose a photo (JPG or PNG)."),
          how: t("On a phone, Share sends the picture straight to WhatsApp, Facebook or Instagram.") } }} /></>;
}
