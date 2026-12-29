# The client must be at least as recent as the servers it saves: PostgreSQL 16.
FROM postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93

RUN apk add --no-cache age rclone

COPY paas-backup paas-restore /usr/local/bin/
RUN chmod 0755 /usr/local/bin/paas-backup /usr/local/bin/paas-restore

USER postgres
ENTRYPOINT []
CMD ["paas-backup"]
