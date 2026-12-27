import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
} from 'lucide-react';
import { FileTreeNode } from '../types';

interface SidebarTreeProps {
  basePath: string;
  nodes: FileTreeNode[];
  selectedPath: string;
  onSelectNode: (node: FileTreeNode) => void;
  onOpenNode: (node: FileTreeNode) => void;
  onRefresh: () => void;
}

function getFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm') || lower.endsWith('.css') || lower.endsWith('.js')) {
    return <FileCode2 size={14} color="#2563eb" style={{ flexShrink: 0 }} />;
  }
  if (/\.(png|jpg|jpeg|gif|svg|webp|ico)$/.test(lower)) {
    return <ImageIcon size={14} color="#059669" style={{ flexShrink: 0 }} />;
  }
  return <FileText size={14} color="#64748b" style={{ flexShrink: 0 }} />;
}

const TreeItem: React.FC<{
  node: FileTreeNode;
  depth: number;
  selectedPath: string;
  onSelectNode: (node: FileTreeNode) => void;
  onOpenNode: (node: FileTreeNode) => void;
}> = ({ node, depth, selectedPath, onSelectNode, onOpenNode }) => {
  const [expanded, setExpanded] = useState(depth < 1);
  const isSelected = selectedPath === node.path;

  return (
    <div>
      <div
        className={`tree-row ${isSelected ? 'selected' : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        onClick={() => {
          onSelectNode(node);
          if (node.isDirectory) {
            setExpanded((prev) => !prev);
          }
        }}
        onDoubleClick={() => onOpenNode(node)}
        title={node.path}
      >
        <span className="tree-caret">
          {node.isDirectory ? (
            expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />
          ) : null}
        </span>
        {node.isDirectory ? (
          expanded ? (
            <FolderOpen size={14} color="#d97706" style={{ flexShrink: 0 }} />
          ) : (
            <Folder size={14} color="#d97706" style={{ flexShrink: 0 }} />
          )
        ) : (
          getFileIcon(node.name)
        )}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{node.name}</span>
      </div>

      {node.isDirectory && expanded && node.children && node.children.length > 0 && (
        <div>
          {node.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelectNode={onSelectNode}
              onOpenNode={onOpenNode}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const SidebarTree: React.FC<SidebarTreeProps> = ({
  basePath,
  nodes,
  selectedPath,
  onSelectNode,
  onOpenNode,
  onRefresh,
}) => {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
          <HardDrive size={14} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {basePath || 'My Web Sites'}
          </span>
        </span>
        <button
          type="button"
          className="btn btn-icon"
          style={{ height: 22, minWidth: 22, border: 'none', background: 'transparent' }}
          onClick={onRefresh}
          title="Refresh directory tree"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="sidebar-tree">
        {nodes.length === 0 ? (
          <div style={{ padding: '12px 10px', fontSize: 12, color: 'var(--text-muted)' }}>
            No cloned projects in this folder yet.
          </div>
        ) : (
          nodes.map((node) => (
            <TreeItem
              key={node.path}
              node={node}
              depth={0}
              selectedPath={selectedPath}
              onSelectNode={onSelectNode}
              onOpenNode={onOpenNode}
            />
          ))
        )}
      </div>
    </aside>
  );
};
