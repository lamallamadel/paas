ROOT   := $(shell cd .. && pwd)
EMBED  := internal/embedded
VERSION ?= dev
COMMIT  ?= $(shell git rev-parse --short HEAD 2>/dev/null || echo none)
LDFLAGS := -s -w -X main.version=$(VERSION) -X main.commit=$(COMMIT)

.PHONY: build clean embed-sync test vet

build: embed-sync
	go build -ldflags "$(LDFLAGS)" -o paas .

embed-sync:
	@mkdir -p $(EMBED)/infra/scripts/paas $(EMBED)/infra/scripts/platform $(EMBED)/infra/platform-contract
	rsync -a --delete --exclude='__pycache__' $(ROOT)/infra/scripts/paas/ $(EMBED)/infra/scripts/paas/
	rsync -a --delete --exclude='__pycache__' $(ROOT)/infra/scripts/platform/ $(EMBED)/infra/scripts/platform/
	rsync -a --delete $(ROOT)/infra/platform-contract/ $(EMBED)/infra/platform-contract/

vet:
	go vet ./...

test:
	go test ./...

clean:
	rm -f paas
	rm -rf $(EMBED)
