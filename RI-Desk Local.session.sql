ALTER TABLE clients
ADD CONSTRAINT unique_client_code UNIQUE (clientcode);