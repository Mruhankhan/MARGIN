import { requireCtx } from "@/server/auth/session";
import { PageHeader, Panel } from "@/components/ui";
import { LearnList } from "@/components/client/tour";

export const metadata = { title: "Learn Margin" };

export default async function LearnPage() {
  await requireCtx();
  return (
    <>
      <PageHeader
        title="Learn Margin"
        sub="Guided walkthroughs on your real pages. They only point and explain: nothing is sent, bought, approved or signed while one runs, and you can stop at any step and continue later."
      />
      <Panel flush>
        <LearnList />
      </Panel>
      <p className="small muted mt-3">Help in the top bar opens the guide for the page you are on.</p>
    </>
  );
}
