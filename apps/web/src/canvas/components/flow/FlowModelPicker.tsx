"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";

export type FlowModelOption = {
  id: string;
  name: string;
};

type FlowModelPickerProps = {
  value: string;
  options: FlowModelOption[];
  placeholder: string;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (value: string) => void;
};

/** 和节点输入框同一套：发送按钮左侧的模型下拉。 */
export function FlowModelPicker({
  value,
  options,
  placeholder,
  disabled = false,
  ariaLabel,
  onChange,
}: FlowModelPickerProps) {
  const selected = options.find((item) => item.id === value);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-8 max-w-44 shrink-0 justify-between gap-2 p-2! text-left text-xs"
          disabled={disabled || options.length === 0}
          aria-label={ariaLabel || placeholder}
        >
          <span className="min-w-0 truncate font-medium">
            {selected?.name || placeholder}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 min-w-44 overflow-y-auto"
      >
        {options.map((item) => (
          <DropdownMenuItem
            key={item.id}
            onClick={() => onChange(item.id)}
            className={value === item.id ? "bg-accent" : ""}
          >
            {item.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
