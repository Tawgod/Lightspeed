FROM postgres:17.9-bookworm
COPY services/lightspeed/productEditStaging.sql /usr/local/share/hc-product-edit/schema.sql
COPY services/lightspeed/product-edit-postgres/grants.sql /usr/local/share/hc-product-edit/grants.sql
COPY --chmod=0755 services/lightspeed/product-edit-postgres/start.sh /usr/local/bin/hc-product-edit-start
ENTRYPOINT ["/usr/local/bin/hc-product-edit-start"]
CMD ["postgres"]
