import { MoreHorizontal, Pencil, Palette, ChevronLeft, ChevronRight, Archive } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import type { PmxBoardColumnColor } from "@/lib/pmxStore";
import { COLUMN_COLOR_STYLES } from "./utils";

const COLORS: PmxBoardColumnColor[] = ["neutral", "blue", "purple", "green"];

interface ColumnHeaderMenuProps {
  onRename: () => void;
  onChangeColor: (color: PmxBoardColumnColor) => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onArchive: () => void;
  canMoveLeft: boolean;
  canMoveRight: boolean;
}

export default function ColumnHeaderMenu({ onRename, onChangeColor, onMoveLeft, onMoveRight, onArchive, canMoveLeft, canMoveRight }: ColumnHeaderMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="p-1 rounded-md text-muted-foreground/50 hover:text-foreground opacity-0 group-hover/col-header:opacity-100 transition-opacity">
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        <DropdownMenuItem onClick={onRename}>
          <Pencil className="h-3.5 w-3.5 mr-2" /> Rename
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Palette className="h-3.5 w-3.5 mr-2" /> Change color
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {COLORS.map((c) => {
              const style = COLUMN_COLOR_STYLES[c];
              return (
                <DropdownMenuItem key={c} onClick={() => onChangeColor(c)}>
                  <span className={cn("h-2.5 w-2.5 rounded-full mr-2", style.dot)} />
                  <span className="capitalize">{c}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onClick={onMoveLeft} disabled={!canMoveLeft}>
          <ChevronLeft className="h-3.5 w-3.5 mr-2" /> Move left
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onMoveRight} disabled={!canMoveRight}>
          <ChevronRight className="h-3.5 w-3.5 mr-2" /> Move right
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onArchive} className="text-red-400 focus:text-red-400">
          <Archive className="h-3.5 w-3.5 mr-2" /> Archive status
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
