/**
 * Manager dashboard shell (force-dynamic) composing stat and grid cards.
 */
import Link from "next/link"
import ManagerStatCards from "@/components/manager/stat-cards/Statcards"
import GridContent from "@/components/manager/grid-content/GridContent"
import { getActiveEmployeesCount, getTotalAnnualPayroll } from "@/lib/supabase/employee"
import { createClient } from "@/utils/supabase/server"

export const dynamic = "force-dynamic"

/**
 * Manager dashboard App Router page.
 * @returns The rendered ManagerDashboardPage UI.
 * @example
 * // Routed page component (ManagerDashboardPage)
 */
export default async function ManagerDashboardPage() {
    const supabase = await createClient()
    const results = await Promise.allSettled([
        getActiveEmployeesCount(supabase),
        getTotalAnnualPayroll(supabase)
    ])

    const totalEmployees = results[0].status === "fulfilled" ? results[0].value : undefined
    const totalAnnualPayroll = results[1].status === "fulfilled" ? results[1].value : undefined

    return (
        <div className="container mx-auto py-4">

            <ManagerStatCards
                totalEmployees={totalEmployees}
                totalAnnualPayroll={totalAnnualPayroll}
            />

            <Link className="my-4 inline-block underline" href="/manager/payroll-assistant">Open payroll assistant</Link>
            <GridContent />

        </div>
    )
}
