import { useEffect, useMemo, useState } from "react";
import { Sparkles, Activity, TrendingUp, Building2 } from "lucide-react";
import StatCard from "@/components/app/StatCard";
import PageHeader from "@/components/app/PageHeader";
import { supabase } from "@/integrations/supabase/client";

const fmt = (n: number) => n.toLocaleString();

type CompanyRow = {
  id: string;
  name: string;
  subscription_plan: string | null;
  is_active: boolean | null;
};

type ProjectRow = {
  id: string;
  company_id: string | null;
};

type FeedbackRow = {
  id: string;
  project_id: string | null;
  created_at: string | null;
  ai_analysis: unknown | null;
  ai_status: string | null;
};

type TenantUsage = {
  id: string;
  name: string;
  plan: string;
  monthlyAi: number;
};

type MonthlyUsage = {
  month: string;
  value: number;
};

const formatPlan = (plan?: string | null) => {
  const value = plan || "starter";
  return value.charAt(0).toUpperCase() + value.slice(1);
};

const isAnalyzed = (feedback: FeedbackRow) => {
  const status = feedback.ai_status?.toLowerCase() || "";
  return Boolean(feedback.ai_analysis) || ["completed", "analyzed", "done"].includes(status);
};

const getMonthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

const getLast12Months = () => {
  const months: MonthlyUsage[] = [];
  const now = new Date();

  for (let i = 11; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      month: date.toLocaleString("en", { month: "short" }),
      value: 0,
    });
  }

  return months;
};

const UsagePage = () => {
  const [tenantUsage, setTenantUsage] = useState<TenantUsage[]>([]);
  const [monthlyUsage, setMonthlyUsage] = useState<MonthlyUsage[]>(getLast12Months());
  const [apiCalls24h, setApiCalls24h] = useState(0);
  const [processingQueue, setProcessingQueue] = useState(0);
  const [failedAnalyses, setFailedAnalyses] = useState(0);
  const [growth, setGrowth] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadUsage = async () => {
      setLoading(true);

      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const startOf24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const [
        companiesResult,
        projectsResult,
        feedbackResult,
        activityResult,
      ] = await Promise.all([
        supabase
          .from("companies")
          .select("id, name, subscription_plan, is_active")
          .order("name", { ascending: true }),
      
        supabase
          .from("projects")
          .select("id, company_id"),
      
        supabase
          .from("feedback")
          .select("id, project_id, created_at, ai_analysis, ai_status"),
      
        (supabase as any)
          .from("activity_logs")
          .select("id", { count: "exact", head: true })
          .gte("created_at", startOf24h.toISOString())
      ]);

      if (companiesResult.error) {
        console.error("Failed to load companies:", companiesResult.error);
      }

      if (projectsResult.error) {
        console.error("Failed to load projects:", projectsResult.error);
      }

      if (feedbackResult.error) {
        console.error("Failed to load feedback:", feedbackResult.error);
      }

      if (activityResult.error) {
        console.error("Failed to load activity logs:", activityResult.error);
      }

      const companies = (companiesResult.data ?? []) as CompanyRow[];
      const projects = (projectsResult.data ?? []) as ProjectRow[];
      const feedback = (feedbackResult.data ?? []) as unknown as FeedbackRow[];

      const projectCompanyMap = new Map<string, string>();
      projects.forEach((project) => {
        if (project.id && project.company_id) {
          projectCompanyMap.set(project.id, project.company_id);
        }
      });

      const analyzedFeedback = feedback.filter(isAnalyzed);

      const tenantCounts = new Map<string, number>();
      companies.forEach((company) => tenantCounts.set(company.id, 0));

      let currentMonthTotal = 0;
      let lastMonthTotal = 0;

      analyzedFeedback.forEach((item) => {
        const dateValue = item.created_at
        if (!dateValue || !item.project_id) return;

        const date = new Date(dateValue);
        const companyId = projectCompanyMap.get(item.project_id);

        if (!companyId) return;

        if (date >= startOfMonth) {
          tenantCounts.set(companyId, (tenantCounts.get(companyId) ?? 0) + 1);
          currentMonthTotal++;
        }

        if (date >= startOfLastMonth && date < startOfMonth) {
          lastMonthTotal++;
        }
      });

      const months = getLast12Months();
      const monthIndexMap = new Map<string, number>();

      for (let i = 11; i >= 0; i--) {
        const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
        monthIndexMap.set(getMonthKey(date), 11 - i);
      }

      analyzedFeedback.forEach((item) => {
        const dateValue = item.created_at
        if (!dateValue) return;

        const date = new Date(dateValue);
        const key = getMonthKey(date);
        const index = monthIndexMap.get(key);

        if (index !== undefined) {
          months[index].value += 1;
        }
      });

      const mappedTenants: TenantUsage[] = companies.map((company) => ({
        id: company.id,
        name: company.name,
        plan: formatPlan(company.subscription_plan),
        monthlyAi: tenantCounts.get(company.id) ?? 0,
      }));

      const queueCount = feedback.filter(
        (item) => item.ai_status?.toLowerCase() === "processing"
      ).length;

      const failedCount = feedback.filter(
        (item) => item.ai_status?.toLowerCase() === "failed"
      ).length;

      const growthValue =
        lastMonthTotal === 0
          ? currentMonthTotal > 0
            ? 100
            : 0
          : Math.round(((currentMonthTotal - lastMonthTotal) / lastMonthTotal) * 100);

      setTenantUsage(mappedTenants);
      setMonthlyUsage(months);
      setApiCalls24h(activityResult.count ?? 0);
      setProcessingQueue(queueCount);
      setFailedAnalyses(failedCount);
      setGrowth(growthValue);
      setLoading(false);
    };

    loadUsage();
  }, []);

  const total = useMemo(
    () => tenantUsage.reduce((sum, tenant) => sum + tenant.monthlyAi, 0),
    [tenantUsage]
  );

  const avgPerTenant = tenantUsage.length
    ? Math.round(total / tenantUsage.length)
    : 0;

  const max = Math.max(...monthlyUsage.map((m) => m.value), 1);

  const sortedTenants = useMemo(
    () => [...tenantUsage].sort((a, b) => b.monthlyAi - a.monthlyAi),
    [tenantUsage]
  );

  const tenantMax = Math.max(...sortedTenants.map((t) => t.monthlyAi), 1);

  return (
    <>
      <PageHeader
        eyebrow="Usage Monitoring"
        title="Platform usage"
        description="AI processing, system activity, and per-tenant consumption."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="AI analyses (mo)"
          value={fmt(total)}
          delta="Analyzed feedback this month"
          icon={Sparkles}
          trend="neutral"
        />

        <StatCard
          label="System activity (24h)"
          value={fmt(apiCalls24h)}
          delta="Activity logs in last 24 hours"
          icon={Activity}
          trend="neutral"
        />

        <StatCard
          label="Avg per tenant"
          value={fmt(avgPerTenant)}
          delta={`${tenantUsage.length} tenant${tenantUsage.length === 1 ? "" : "s"}`}
          icon={Building2}
          trend="neutral"
        />

        <StatCard
          label="Growth"
          value={`${growth}%`}
          delta="Compared with last month"
          icon={TrendingUp}
          trend={growth > 0 ? "up" : growth < 0 ? "down" : "neutral"}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 bg-card border border-border rounded-2xl shadow-card p-6">
          <h2 className="font-display font-semibold text-lg">
            AI processing trend
          </h2>
          <p className="text-sm text-muted-foreground">
            Monthly analyzed feedback, last 12 months
          </p>

          <div className="mt-6 h-64 flex items-end gap-2 border-b border-border">
            {monthlyUsage.map((m) => (
              <div
                key={m.month}
                className="flex-1 flex flex-col items-center gap-2"
              >
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {m.value}
                </span>

                <div
                  className="w-full bg-gradient-to-t from-accent to-accent/40 rounded-md hover:opacity-80 transition-smooth"
                  style={{
                    height: `${(m.value / max) * 220}px`,
                    minHeight: m.value === 0 ? "6px" : "14px",
                  }}
                />

                <span className="text-[10px] text-muted-foreground font-medium">
                  {m.month}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl shadow-card p-6">
          <h2 className="font-display font-semibold text-lg">System health</h2>
          <p className="text-sm text-muted-foreground">Live database status</p>

          <dl className="mt-5 space-y-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Database</dt>
              <dd className="font-semibold text-success">Connected</dd>
            </div>

            <div className="flex justify-between">
              <dt className="text-muted-foreground">AI queue</dt>
              <dd className="font-semibold">{processingQueue}</dd>
            </div>

            <div className="flex justify-between">
              <dt className="text-muted-foreground">Failed analyses</dt>
              <dd className="font-semibold">{failedAnalyses}</dd>
            </div>

            <div className="flex justify-between">
              <dt className="text-muted-foreground">Activity logs 24h</dt>
              <dd className="font-semibold">{apiCalls24h}</dd>
            </div>

            <div className="flex justify-between">
              <dt className="text-muted-foreground">Tenants</dt>
              <dd className="font-semibold">{tenantUsage.length}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="mt-8 bg-card border border-border rounded-2xl shadow-card overflow-hidden">
        <div className="p-6 border-b border-border">
          <h2 className="font-display font-semibold text-lg">
            Per-tenant AI usage
          </h2>
          <p className="text-sm text-muted-foreground">
            Monthly AI usage calculated from feedback analysis records.
          </p>
        </div>

        <div className="divide-y divide-border">
          {loading ? (
            <div className="px-6 py-6 text-sm text-muted-foreground">
              Loading tenant usage...
            </div>
          ) : sortedTenants.length === 0 ? (
            <div className="px-6 py-6 text-sm text-muted-foreground">
              No tenants found in database.
            </div>
          ) : (
            sortedTenants.map((tenant) => (
              <div
                key={tenant.id}
                className="px-6 py-4 grid grid-cols-12 gap-4 items-center hover:bg-secondary/30 transition-smooth"
              >
                <div className="col-span-4 flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-accent-soft flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4 text-accent" />
                  </div>

                  <div className="min-w-0">
                    <p className="font-medium truncate">{tenant.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {tenant.plan}
                    </p>
                  </div>
                </div>

                <div className="col-span-6">
                  <div className="h-2 rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full bg-gradient-accent"
                      style={{
                        width:
                          tenant.monthlyAi === 0
                            ? "0%"
                            : `${(tenant.monthlyAi / tenantMax) * 100}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="col-span-2 text-right">
                  <p className="font-display font-semibold tabular-nums">
                    {fmt(tenant.monthlyAi)}
                  </p>
                  <p className="text-xs text-muted-foreground">analyses</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
};

export default UsagePage;