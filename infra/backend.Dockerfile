FROM maven:3.9-eclipse-temurin-21 AS compile
WORKDIR /build
COPY backend/pom.xml .
COPY backend/src/main src/main
RUN mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=compile /build/target/manage-*.jar api.jar
USER 10001
ENTRYPOINT ["java","-jar","api.jar"]
