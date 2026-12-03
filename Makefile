NPM_MOD_DIR := $(CURDIR)/node_modules
NPM_BIN_DIR := $(NPM_MOD_DIR)/.bin

.PHONY: install_dependency lint format test

all: lint

install_dependency:
	npm install

lint:
	$(NPM_BIN_DIR)/eslint . --report-unused-disable-directives

format:
	$(NPM_BIN_DIR)/eslint . --report-unused-disable-directives --fix

test:
	node test/configs.test.js
	node test/own-changes.test.js
