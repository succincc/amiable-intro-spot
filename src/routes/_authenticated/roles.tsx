import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

import { EligibleRoles } from "@/components/roles/eligible-roles";

export const Route = createFileRoute("/_authenticated/roles")({
  head: () => ({
    meta: [
      { title: "Eligible Roles · ApplyNow" },
      {
        name: "description",
        content:
          "The roles your resume shows you could be hired for, and what ApplyNow searches for.",
      },
    ],
  }),
  component: RolesPage,
});

function RolesPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-6">
      <Link
        to="/settings"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden /> Search preferences
      </Link>
      <EligibleRoles wide />
    </div>
  );
}
