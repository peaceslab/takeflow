"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, CardHeader, CardTitle, CardContent } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";

function ErrorFallback({
  onReset,
  message,
}: {
  onReset: () => void;
  message?: string;
}) {
  const t = useTranslations("shell");
  return (
    <div className="flex h-screen items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardHeader>
          <CardTitle className="text-red-600">{t("errorTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("errorBody")}</p>
          {message ? (
            <div className="text-xs bg-muted p-3 rounded-md overflow-auto max-h-40">
              <pre className="whitespace-pre-wrap">{message}</pre>
            </div>
          ) : null}
          <Button onClick={onReset} className="w-full">
            {t("reload")}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    // 刷新页面
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <ErrorFallback
          onReset={this.handleReset}
          message={this.state.error?.message}
        />
      );
    }

    return this.props.children;
  }
}

