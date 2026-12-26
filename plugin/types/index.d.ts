export interface RexPage {
  readonly cwd: string;
  readonly origin: string;
}

declare module "claude-code" {
  interface PluginState {
    "rex-pane": { page: RexPage };
  }
}
