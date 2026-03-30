export const DASHBOARD_APP_NAME = "paas-dashboard";

export function selfDeployErrorResponse(action: string) {
  return {
    error: `Cannot ${action} the dashboard from the dashboard. Use CLI: bash infra/scripts/deploy/apply-project.sh platform-dashboard [kubeconfig] --force`,
  };
}
