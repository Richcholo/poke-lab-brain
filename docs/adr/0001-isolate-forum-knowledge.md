# Keep forum research in a separate local index

The V2 builder replaces an entire index, and the evaluator includes every indexed kind and the shared snapshot in its context identity. A combined manifest would require rebuilding unrelated records and would invalidate pending verification previews whenever a forum post changed. V3 will reuse the existing index machinery in a separate file for forum claims, so refreshing research preserves team evidence and evaluation identity.
