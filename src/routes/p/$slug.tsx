import { createFileRoute } from "@tanstack/react-router";
import { getPublicPortfolio } from "@/lib/visibility.functions";
import type { PageValue } from "@/lib/visibility";

export const Route = createFileRoute("/p/$slug")({
  loader: async ({ params }) => {
    return getPublicPortfolio({ data: { slug: params.slug } });
  },
  head: () => ({
    meta: [
      { title: "Profile · ApplyNow" },
      { name: "description", content: "Shared candidate profile on ApplyNow." },
      { property: "og:title", content: "Profile · ApplyNow" },
      { property: "og:description", content: "Shared candidate profile on ApplyNow." },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublicPortfolioPage,
});

function renderValue(value: PageValue) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const str = String(value);
  if (/^https:\/\//i.test(str)) {
    return (
      <a href={str} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">
        {str}
      </a>
    );
  }
  return <span className="break-words">{str}</span>;
}

function PublicPortfolioPage() {
  const { page } = Route.useLoaderData();
  if (!page) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <p className="text-sm text-muted-foreground">This page is not available.</p>
      </main>
    );
  }
  const entries = Object.entries(page);
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-10">
      <dl className="divide-y divide-border border border-border bg-card text-sm">
        {entries.map(([label, value]) => (
          <div key={label} className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[160px_1fr]">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="min-w-0">{renderValue(value)}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}