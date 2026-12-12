import { Component, type ReactNode } from 'react';

// A migrated view that throws while rendering (a malformed server answer, say) must end like any other failed
// request: the shell keeps its navigation and shows the failure message, instead of the whole root unmounting.
export class Boundary extends Component<{ fail: (reason: unknown) => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(error: unknown) { this.props.fail(error); }
  render() { return this.state.broken ? null : this.props.children; }
}
