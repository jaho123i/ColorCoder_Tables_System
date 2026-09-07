import * as React from 'react';

interface Props {
	children: React.ReactNode;
}

interface State {
	error: Error | null;
}

/** Catches render errors so the board never shows a silent gray page. */
export class ErrorBoundary extends React.Component<Props, State> {
	state: State = { error: null };

	static getDerivedStateFromError(error: Error): State {
		return { error };
	}

	componentDidCatch(error: Error, info: React.ErrorInfo): void {
		console.error('ColorCoder board render error:', error, info);
	}

	render(): React.ReactNode {
		if (this.state.error) {
			return (
				<div className="board-error">
					<h3>ColorCoder failed to render this board</h3>
					<pre>{this.state.error.message}</pre>
					<button onClick={() => this.setState({ error: null })}>Retry</button>
				</div>
			);
		}
		return this.props.children;
	}
}