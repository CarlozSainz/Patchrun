/**
 * Patchrun Dependency Graph Caching System
 * Provides disk-based caching with invalidation for dependency graphs
 */

import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { createHash } from "crypto";
import type { DependencyGraph } from "./dep-types.js";

export interface CacheMetadata {
  version: string;
  timestamp: number;
  fileHashes: Map<string, string>;
  filesProcessed: number;
}

export interface CachedGraph {
  graph: DependencyGraph;
  metadata: CacheMetadata;
}

export class GraphCache {
  private cacheDir: string;
  private cacheFile: string;
  private metadataFile: string;

  constructor(projectRoot: string, cacheSubdir: string = ".patchrun/cache") {
    this.cacheDir = join(projectRoot, cacheSubdir);
    this.cacheFile = join(this.cacheDir, "dependency-graph.json");
    this.metadataFile = join(this.cacheDir, "metadata.json");

    // Ensure cache directory exists
    if (!existsSync(this.cacheDir)) {
      mkdirSync(this.cacheDir, { recursive: true });
    }
  }

  /**
   * Compute hash of file content for change detection
   */
  private hashFile(filePath: string): string {
    try {
      const content = readFileSync(filePath, "utf-8");
      return createHash("sha256").update(content).digest("hex");
    } catch (e) {
      // File doesn't exist or can't be read
      return "";
    }
  }

  /**
   * Compute hashes for all files in the graph
   */
  private computeFileHashes(files: string[]): Map<string, string> {
    const hashes = new Map<string, string>();
    for (const file of files) {
      hashes.set(file, this.hashFile(file));
    }
    return hashes;
  }

  /**
   * Check if cache is valid based on file modifications
   */
  isCacheValid(files: string[]): boolean {
    if (!existsSync(this.cacheFile) || !existsSync(this.metadataFile)) {
      return false;
    }

    try {
      const metadata = this.loadMetadata();
      if (!metadata) return false;

      // Check if same number of files
      if (metadata.filesProcessed !== files.length) {
        return false;
      }

      // Check if any file has changed
      for (const file of files) {
        const currentHash = this.hashFile(file);
        const cachedHash = metadata.fileHashes.get(file);

        if (currentHash !== cachedHash) {
          return false; // File changed
        }
      }

      return true;
    } catch (e) {
      console.error("Error validating cache:", e);
      return false;
    }
  }

  /**
   * Save dependency graph to cache
   */
  save(graph: DependencyGraph, files: string[]): void {
    try {
      const fileHashes = this.computeFileHashes(files);

      const metadata: CacheMetadata = {
        version: graph.version,
        timestamp: Date.now(),
        fileHashes,
        filesProcessed: files.length,
      };

      // Save graph
      const graphData = {
        nodes: Array.from(graph.nodes.entries()).map(([key, value]) => [key, Array.from(value)]),
        edges: graph.edges,
        version: graph.version,
        metadata: graph.metadata,
      };

      writeFileSync(this.cacheFile, JSON.stringify(graphData, null, 2));

      // Save metadata
      const metadataData = {
        version: metadata.version,
        timestamp: metadata.timestamp,
        fileHashes: Array.from(metadata.fileHashes.entries()),
        filesProcessed: metadata.filesProcessed,
      };

      writeFileSync(this.metadataFile, JSON.stringify(metadataData, null, 2));

      console.log(`✓ Cached dependency graph (${files.length} files)`);
    } catch (e) {
      console.error("Error saving cache:", e);
    }
  }

  /**
   * Get cache statistics
   */
  getStats(): { exists: boolean; timestamp?: number; filesProcessed?: number } {
    if (!existsSync(this.cacheFile) || !existsSync(this.metadataFile)) {
      return { exists: false };
    }
    try {
      const metadata = this.loadMetadata();
      if (!metadata) return { exists: false };
      return {
        exists: true,
        timestamp: metadata.timestamp,
        filesProcessed: metadata.filesProcessed,
      };
    } catch {
      return { exists: false };
    }
  }

  /**
   * Load dependency graph from cache
   */
  load(): DependencyGraph | null {
    if (!existsSync(this.cacheFile)) {
      return null;
    }

    try {
      const data = JSON.parse(readFileSync(this.cacheFile, "utf-8"));

      // Reconstruct the graph with proper Map/Set types
      const graph: DependencyGraph = {
        nodes: new Map(data.nodes.map(([key, value]: [string, string[]]) => [key, new Set(value)])),
        edges: data.edges,
        version: data.version,
        metadata: data.metadata,
      };

      return graph;
    } catch (e) {
      console.error("Error loading cache:", e);
      return null;
    }
  }

  /**
   * Load cache metadata
   */
  private loadMetadata(): CacheMetadata | null {
    if (!existsSync(this.metadataFile)) {
      return null;
    }

    try {
      const data = JSON.parse(readFileSync(this.metadataFile, "utf-8"));

      return {
        version: data.version,
        timestamp: data.timestamp,
        fileHashes: new Map(data.fileHashes),
        filesProcessed: data.filesProcessed,
      };
    } catch (e) {
      console.error("Error loading metadata:", e);
      return null;
    }
  }

  /**
   * Invalidate cache (delete cache files)
   */
  invalidate(): void {
    try {
      if (existsSync(this.cacheFile)) {
        const fs = require("fs");
        fs.unlinkSync(this.cacheFile);
      }
      if (existsSync(this.metadataFile)) {
        const fs = require("fs");
        fs.unlinkSync(this.metadataFile);
      }
      console.log("✓ Cache invalidated");
    } catch (e) {
      console.error("Error invalidating cache:", e);
    }
  }

  /**
   * Get files that have changed since cache was created
   */
  getChangedFiles(files: string[]): string[] {
    const metadata = this.loadMetadata();
    if (!metadata) {
      return files; // All files are "changed" if no cache exists
    }

    const changed: string[] = [];

    for (const file of files) {
      const currentHash = this.hashFile(file);
      const cachedHash = metadata.fileHashes.get(file);

      if (currentHash !== cachedHash) {
        changed.push(file);
      }
    }

    return changed;
  }

  /**
   * Get cache statistics
   */
  getStats(): { exists: boolean; timestamp?: number; filesProcessed?: number } {
    const metadata = this.loadMetadata();

    if (!metadata) {
      return { exists: false };
    }

    return {
      exists: true,
      timestamp: metadata.timestamp,
      filesProcessed: metadata.filesProcessed,
    };
  }
}
