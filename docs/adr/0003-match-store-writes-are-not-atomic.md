# Match store writes are not atomic

The match store writes files directly, with no temporary file and rename, locking or crash recovery. An interrupted write can leave a partial file that counts as built, and overlapping writes of one file can mix their contents; delete the file to rebuild it. Protection against partial writes is out of scope for a local, single-user tool.
